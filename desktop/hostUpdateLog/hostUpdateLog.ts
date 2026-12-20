import { spawn } from 'node:child_process'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { open, readFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * The output of the latest Agent Center update or promotion. Updates run in
 * whichever process asked for one (Agent Center, Agent Center Preview or
 * `npm run promote`), so the log is a file beside the snapshots that every
 * build can read while the update runs and after it ends.
 */
/** What an update brings in: the commits between the two snapshots. */
export type HostUpdateSummary = {
  /** The commit Agent Center ran before, or null for its first build. */
  from: string | null
  to: string
  /** Newest first. */
  changes: { commit: string; subject: string }[]
  /** How many commits there are in all, when `changes` holds only the newest. */
  total: number
}
export type HostUpdateLog = {
  startedAt: string
  summary?: HostUpdateSummary
  /** Set once the update ended, with whether it succeeded. */
  finishedAt?: string
  ok?: boolean
  /** Why it failed, or what it produced. */
  message?: string
  /** The last lines of output, oldest first. */
  lines: string[]
}
export type UpdateLogger = (line: string) => void

const logFile = (userData: string): string => path.join(userData, 'host', 'update.log')
const runFile = (userData: string): string =>
  path.join(userData, 'host', 'update-run.json')
const historyFile = (userData: string): string =>
  path.join(userData, 'host', 'update-history.jsonl')
export type HostUpdateHistoryEntry = {
  startedAt: string
  finishedAt: string
  ok: boolean
  commit?: string
  message?: string
}
// Terminal colours and cursor moves from npm and vite.
// oxlint-disable-next-line no-control-regex
const ansi = /\u001b\[[0-9;?]*[ -/]*[@-~]/g

/**
 * Starts a fresh log for one update. `mirror` also receives every line, such
 * as the terminal running `npm run promote`.
 */
export function startUpdateLog(props: { userData: string; mirror?: UpdateLogger }): {
  log: UpdateLogger
  /** Records what the update brings in, shown above its output. */
  describe: (summary: HostUpdateSummary) => void
  finish: (result: { ok: boolean; message?: string }) => void
} {
  mkdirSync(path.dirname(logFile(props.userData)), { recursive: true })
  const startedAt = new Date().toISOString()
  writeFileSync(logFile(props.userData), '')
  writeFileSync(runFile(props.userData), JSON.stringify({ startedAt }))
  const log: UpdateLogger = (line) => {
    const clean = line.replace(ansi, '').trimEnd()
    if (!clean.trim()) return
    try {
      appendFileSync(logFile(props.userData), `${clean}\n`)
    } catch {
      /* A log that cannot be written never fails the update. */
    }
    props.mirror?.(clean)
  }
  let summary: HostUpdateSummary | undefined
  let finished = false
  return {
    log,
    describe: (next) => {
      summary = next
      try {
        writeFileSync(runFile(props.userData), JSON.stringify({ startedAt, summary }))
      } catch {
        /* As above. */
      }
    },
    finish: (result) => {
      if (finished) return
      finished = true
      const finishedAt = new Date().toISOString()
      log(
        result.ok ? `✓ ${result.message ?? 'Done.'}` : `✗ ${result.message ?? 'Failed.'}`,
      )
      try {
        writeFileSync(
          runFile(props.userData),
          JSON.stringify({
            startedAt,
            summary,
            finishedAt,
            ...result,
          }),
        )
        const entry: HostUpdateHistoryEntry = {
          startedAt,
          finishedAt,
          ok: result.ok,
          ...(summary ? { commit: summary.to } : {}),
          ...(result.message ? { message: result.message.slice(0, 1000) } : {}),
        }
        appendFileSync(historyFile(props.userData), `${JSON.stringify(entry)}\n`, {
          mode: 0o600,
        })
      } catch {
        /* As above. */
      }
    },
  }
}

/** Read only the recent tail of a potentially long-running host log. */
async function readTail(props: { file: string; limit: number }): Promise<string> {
  const handle = await open(props.file, 'r').catch(() => null)
  if (!handle) return ''
  try {
    const { size } = await handle.stat()
    const offset = Math.max(0, size - props.limit)
    const buffer = Buffer.alloc(Math.min(size, props.limit))
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset)
    const text = buffer.subarray(0, bytesRead).toString('utf8')
    return offset ? text.slice(text.indexOf('\n') + 1) : text
  } finally {
    await handle.close()
  }
}

export async function readUpdateHistory(props: {
  userData: string
}): Promise<{ entries: HostUpdateHistoryEntry[] }> {
  const text = await readTail({
    file: historyFile(props.userData),
    limit: 256 * 1024,
  }).catch(() => '')
  const entries = text
    .split('\n')
    .filter(Boolean)
    .slice(-50)
    .flatMap((line) => {
      try {
        const entry = JSON.parse(line) as HostUpdateHistoryEntry
        return typeof entry.startedAt === 'string' &&
          typeof entry.finishedAt === 'string' &&
          typeof entry.ok === 'boolean'
          ? [entry]
          : []
      } catch {
        return []
      }
    })
  return { entries: entries.reverse() }
}

/** The latest update's log, or null when no update has run. */
export async function readUpdateLog(props: {
  userData: string
  maxLines?: number
}): Promise<HostUpdateLog | null> {
  const run = await readFile(runFile(props.userData), 'utf8')
    .then((text) => JSON.parse(text) as Omit<HostUpdateLog, 'lines'>)
    .catch(() => null)
  if (!run?.startedAt) return null
  const text = await readTail({
    file: logFile(props.userData),
    limit: 1024 * 1024,
  }).catch(() => '')
  const lines = text.split('\n').filter(Boolean)
  return { ...run, lines: lines.slice(-(props.maxLines ?? 400)) }
}

/**
 * Runs a command and streams its output to `log` line by line. Without a log
 * it only keeps the output, so a failure can say what went wrong.
 */
export function runLogged(props: {
  command: string
  args: string[]
  cwd: string
  env?: NodeJS.ProcessEnv
  log?: UpdateLogger
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const tail: string[] = []
    const child = spawn(props.command, props.args, {
      cwd: props.cwd,
      env: props.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const read = (stream: NodeJS.ReadableStream) => {
      let partial = ''
      stream.setEncoding('utf8')
      stream.on('data', (chunk: string) => {
        const parts = (partial + chunk).split(/\r?\n|\r/)
        partial = parts.pop() ?? ''
        for (const line of parts) {
          props.log?.(line)
          tail.push(line)
          if (tail.length > 40) tail.shift()
        }
      })
      stream.on('end', () => {
        if (!partial) return
        props.log?.(partial)
        tail.push(partial)
      })
    }
    read(child.stdout!)
    read(child.stderr!)
    child.on('error', reject)
    child.on('close', (code, signal) => {
      if (code === 0) return resolve()
      const output = tail
        .map((line) => line.replace(ansi, ''))
        .join('\n')
        .trim()
      reject(
        new Error(
          `Command failed: ${props.command} ${props.args.join(' ')} (${signal ?? `exit ${code}`})${output ? `\n${output}` : ''}`,
        ),
      )
    })
  })
}
