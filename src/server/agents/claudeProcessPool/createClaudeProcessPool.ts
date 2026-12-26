import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import { handleClaudeControlRequest } from '../claudeStream/claudeQuestionBridge/claudeQuestionBridge'

/** What one turn listens to while it owns the process. */
export type ClaudeTurnHandlers = {
  line: (line: Record<string, any>) => void
  stderr: (chunk: string) => void
  /** The process ended during the turn (crash, kill, or stop). */
  exit: (code: number | null) => void
  error: (error: Error) => void
}

export type ClaudeLaunch = {
  command: string
  args: string[]
  cwd: string
  env: NodeJS.ProcessEnv
}

type Entry = {
  signature: string
  child: ChildProcessWithoutNullStreams
  directory: string
  /** The session the process works in: the one it resumed, then the one it reports. */
  session?: string
  handlers?: ClaudeTurnHandlers
  /** The uuid of the message the current turn sent, and whether Claude has started it. */
  turnMessage?: { id: string; queued: boolean; started: boolean }
  turnAbort?: AbortController
  idleTimer?: ReturnType<typeof setTimeout>
}

/**
 * Claude can run turns nobody sent: after a resume it reports background
 * tasks from the previous process (`task_notification`) and finishes that
 * turn with an empty `result` before it starts the queued message. The CLI
 * tags our message's lifecycle and result with the uuid we sent, so lines
 * from a turn queued ahead of ours, and results for other messages, are
 * dropped. A CLI without these fields passes every line through.
 */
function belongsToTurn(args: {
  line: Record<string, any>
  turn: Entry['turnMessage']
}): boolean {
  const turn = args.turn
  if (!turn) return true
  if (args.line.type === 'command_lifecycle') {
    if (args.line.command_uuid === turn.id) {
      if (args.line.state === 'queued') turn.queued = true
      if (args.line.state === 'started') turn.started = true
    }
    return true
  }
  // Session and status lines describe the process, not one turn.
  if (args.line.type === 'system') return true
  if (turn.queued && !turn.started) return false
  if (args.line.type === 'result' && Array.isArray(args.line.user_message_uuids))
    return args.line.user_message_uuids.includes(turn.id)
  return true
}

function dispatchClaudeControlRequest(props: {
  entry: Entry
  line: Record<string, any>
}): void {
  void handleClaudeControlRequest({
    line: props.line,
    directory: join(props.entry.directory, 'questions'),
    writeLine: (text) => {
      if (props.entry.child.exitCode === null && props.entry.child.stdin.writable) {
        props.entry.child.stdin.write(`${text}\n`)
      }
    },
    signal: props.entry.turnAbort?.signal,
  })
}

function retireClaudeEntry(props: {
  entries: Map<string, Entry>
  key: string
  entry: Entry
}): void {
  if (props.entries.get(props.key) === props.entry) props.entries.delete(props.key)
  props.entry.turnAbort?.abort()
  clearTimeout(props.entry.idleTimer)
  if (props.entry.child.exitCode === null && !props.entry.child.killed)
    props.entry.child.kill()
}

/** Agents a person comes back to within this long reuse their warm process. */
const DEFAULT_IDLE_MS = 15 * 60_000

/**
 * Keeps one long-lived Claude Code process per agent or conversation and sends
 * it each turn as a stream-json user message, instead of starting
 * `claude -p --resume` for every turn. A warm process skips the CLI start, the
 * session reload, and every MCP server start. A process is replaced when what
 * it was started with changes (`signature`: model, effort, system prompt, MCP
 * servers, directories, account) or when the session it should continue is
 * not the one it is in, and it is stopped after `idleMs` without a turn.
 */
export function createClaudeProcessPool(props: { idleMs?: number } = {}): {
  pool: {
    turn: (args: {
      key: string
      signature: string
      /** The session the turn continues; undefined starts a new one. */
      sessionId?: string
      launch: (args: { directory: string }) => Promise<ClaudeLaunch>
      /** Runs before the message is sent, e.g. to refresh files the process reads. */
      beforeSend?: (args: { directory: string }) => Promise<void>
      message: string
      handlers: ClaudeTurnHandlers
    }) => Promise<{
      child: ChildProcessWithoutNullStreams
      reused: boolean
      directory: string
      end: () => void
    }>
    busy: (args: { key: string }) => boolean
    stop: (args: { key: string }) => void
    close: () => void
  }
} {
  const idleMs = props.idleMs ?? DEFAULT_IDLE_MS
  const entries = new Map<string, Entry>()

  const retire = (args: { key: string; entry: Entry }): void =>
    retireClaudeEntry({ entries, key: args.key, entry: args.entry })

  const start = async (args: {
    key: string
    signature: string
    sessionId?: string
    launch: (args: { directory: string }) => Promise<ClaudeLaunch>
  }): Promise<Entry> => {
    const directory = await mkdtemp(join(tmpdir(), 'ac-claude-'))
    const launch = await args.launch({ directory }).catch(async (error: unknown) => {
      await rm(directory, { recursive: true, force: true }).catch(() => undefined)
      throw error
    })
    const child = spawn(launch.command, launch.args, {
      cwd: launch.cwd,
      env: launch.env,
      stdio: 'pipe',
    })
    const entry: Entry = {
      signature: args.signature,
      child,
      directory,
      ...(args.sessionId ? { session: args.sessionId } : {}),
    }
    entries.set(args.key, entry)
    child.stdin.on('error', () => undefined)
    createInterface({ input: child.stdout }).on('line', (line) => {
      let parsed: Record<string, any>
      try {
        parsed = JSON.parse(line) as Record<string, any>
      } catch {
        return
      }
      if (typeof parsed.session_id === 'string' && parsed.session_id)
        entry.session = parsed.session_id
      if (parsed.type === 'control_request') {
        dispatchClaudeControlRequest({ entry, line: parsed })
        return
      }
      if (belongsToTurn({ line: parsed, turn: entry.turnMessage }))
        entry.handlers?.line(parsed)
    })
    child.stderr.on('data', (chunk: Buffer) => entry.handlers?.stderr(String(chunk)))
    child.on('error', (error) => entry.handlers?.error(error))
    child.on('close', (code) => {
      if (entries.get(args.key) === entry) entries.delete(args.key)
      entry.turnAbort?.abort()
      clearTimeout(entry.idleTimer)
      const handlers = entry.handlers
      entry.handlers = undefined
      handlers?.exit(code)
      void rm(directory, { recursive: true, force: true }).catch(() => undefined)
    })
    return entry
  }

  return {
    pool: {
      turn: async (args) => {
        const existing = entries.get(args.key)
        const reusable =
          existing &&
          existing.child.exitCode === null &&
          !existing.child.killed &&
          existing.signature === args.signature &&
          (existing.session ?? undefined) === (args.sessionId ?? undefined)
        if (existing?.handlers)
          throw new Error('This agent is still responding. Try again when it finishes.')
        if (existing && !reusable) retire({ key: args.key, entry: existing })
        const entry =
          reusable && existing
            ? existing
            : await start({
                key: args.key,
                signature: args.signature,
                ...(args.sessionId ? { sessionId: args.sessionId } : {}),
                launch: args.launch,
              })
        clearTimeout(entry.idleTimer)
        entry.turnAbort?.abort()
        entry.turnAbort = new AbortController()
        entry.handlers = args.handlers
        try {
          await args.beforeSend?.({ directory: entry.directory })
        } catch (error) {
          entry.handlers = undefined
          throw error
        }
        const messageId = randomUUID()
        entry.turnMessage = { id: messageId, queued: false, started: false }
        entry.child.stdin.write(
          `${JSON.stringify({ type: 'user', uuid: messageId, message: { role: 'user', content: args.message } })}\n`,
        )
        return {
          child: entry.child,
          reused: Boolean(reusable),
          directory: entry.directory,
          end: () => {
            if (entry.handlers !== args.handlers) return
            entry.turnAbort?.abort()
            entry.turnAbort = undefined
            entry.handlers = undefined
            entry.turnMessage = undefined
            if (entries.get(args.key) !== entry) return
            clearTimeout(entry.idleTimer)
            entry.idleTimer = setTimeout(() => retire({ key: args.key, entry }), idleMs)
            entry.idleTimer.unref?.()
          },
        }
      },
      busy: (args) => Boolean(entries.get(args.key)?.handlers),
      stop: (args) => {
        const entry = entries.get(args.key)
        if (entry) retire({ key: args.key, entry })
      },
      close: () => {
        ;[...entries.entries()].forEach(([key, entry]) => retire({ key, entry }))
      },
    },
  }
}
