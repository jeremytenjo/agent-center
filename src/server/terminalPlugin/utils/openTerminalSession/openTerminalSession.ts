import { chmodSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { IPty } from 'node-pty'
import { WebSocket } from 'ws'

import {
  COMMAND_SETTLE_MS,
  noteCommandOutput,
} from '../../commandCompletion/commandCompletion'
import { readPreviewEnvironment } from '../../previewEnvironment/previewEnvironment'
import {
  closeScreen,
  openScreen,
  screenAvailable,
  screenExists,
  terminalScreenName,
} from '../../screenSessions/screenSessions'
import { summarizeTerminalOutputForFailure } from '../../../../modules/workspace/core/terminalFailureMessage/terminalFailureMessage'
import {
  sendToClients,
  type TerminalConnection,
  type TerminalSession,
  type TerminalSessions,
} from '../terminalSession/terminalSession'

const require = createRequire(import.meta.url)

function prepareHelper() {
  if (process.platform === 'win32') return
  const directory = dirname(require.resolve('node-pty/package.json'))
  const candidates = [
    join(directory, 'build/Release/spawn-helper'),
    join(directory, 'prebuilds', `${process.platform}-${process.arch}`, 'spawn-helper'),
  ]
  candidates.filter((path) => existsSync(path)).forEach((path) => chmodSync(path, 0o755))
}

type OpenProps = {
  connection: TerminalConnection
  client: WebSocket
  sessions: TerminalSessions
  editorHelperPath: string
  pollProcesses: () => void
}

/**
 * The session a socket attaches to: the one this server holds, or a new pty
 * that reattaches to its screen session when one survives. Undefined when
 * the socket closed while the preview environment was read.
 */
export async function openTerminalSession(
  props: OpenProps,
): Promise<{ session: TerminalSession; reattached: boolean } | undefined> {
  const { connection, client, sessions } = props
  const { id, cwd, preview } = connection
  let session = sessions.get(id)
  if (session) return { session, reattached: true }
  let env = process.env
  if (preview) {
    env = (
      await readPreviewEnvironment({
        root: cwd,
        agentCenterUrl: connection.agentCenterUrl,
      })
    ).env
    if (client.readyState !== WebSocket.OPEN) return undefined
    session = sessions.get(id)
    if (session) return { session, reattached: true }
  }
  return spawnTerminalSession({ ...props, env })
}

async function spawnTerminalSession(
  props: OpenProps & { env: NodeJS.ProcessEnv },
): Promise<{ session: TerminalSession; reattached: boolean }> {
  const { connection, sessions } = props
  const { id, cwd, cols, rows, persistent, resumeOnly } = connection
  const env = {
    ...props.env,
    CODE_EDITOR: props.editorHelperPath,
    AGENT_CENTER_INSPECTOR_URL: connection.agentCenterUrl,
  }
  prepareHelper()
  const pty: typeof import('node-pty') = require('node-pty')
  const shell =
    process.platform === 'win32'
      ? process.env.COMSPEC || 'cmd.exe'
      : process.env.SHELL || '/bin/sh'
  const screenName =
    persistent && screenAvailable().available
      ? terminalScreenName({ root: cwd, id }).name
      : undefined
  const screen = screenName
    ? openScreen({ root: cwd, name: screenName, resumeOnly, env })
    : undefined
  const createdScreen = screen && !screen.attached ? screenName : undefined
  try {
    if (resumeOnly && !screen)
      throw new Error('The previous terminal session is no longer available.')
    const spawnPty = () =>
      pty.spawn(screen?.executable ?? shell, screen?.args ?? [], {
        name: 'xterm-256color',
        cwd,
        cols,
        rows,
        env: { ...env, TERM: 'xterm-256color' } as Record<string, string>,
      })
    const terminal = spawnPty()
    const session: TerminalSession = {
      terminal,
      clients: new Set(),
      history: '',
      cols,
      rows,
      cwd,
      screenName,
      workspaceId: connection.workspaceId,
      startedAt: Date.now(),
      script: connection.script,
      preview: connection.preview,
    }
    sessions.set(id, session)
    watchTerminal({
      id,
      session,
      sessions,
      pollProcesses: props.pollProcesses,
      reattach: screen?.attached ? spawnPty : undefined,
    })
    return { session, reattached: screen?.attached ?? false }
  } catch (error) {
    if (createdScreen) closeScreen({ name: createdScreen })
    throw error
  }
}

/** Streams a session's output to its clients and reports how it exited. */
function watchTerminal(props: {
  id: string
  session: TerminalSession
  sessions: TerminalSessions
  pollProcesses: () => void
  /** Spawns the screen attach client again, for a session that already existed. */
  reattach?: () => IPty
  attempt?: number
}): void {
  const { id, session: current, sessions } = props
  const terminal = current.terminal
  const startedAt = Date.now()
  terminal.onData((data) => {
    current.history = (current.history + data).slice(-1_000_000)
    if (current.command) {
      const noted = noteCommandOutput({ command: current.command, data, now: Date.now() })
      current.command = noted.command
      // Check soon after the shell starts it, not at the next poll.
      if (noted.accepted) setTimeout(props.pollProcesses, COMMAND_SETTLE_MS + 50).unref()
    }
    sendToClients({ session: current, message: { type: 'data', data } })
  })
  terminal.onExit(({ exitCode }) => {
    if (current.terminal !== terminal) return
    /*
     * Screen 4.00's attach client sometimes exits at once with "WriteMessage:
     * Broken pipe" while the session itself keeps running. Attach again rather
     * than reporting a running session as ended.
     */
    const attempt = props.attempt ?? 1
    if (
      props.reattach &&
      attempt < 3 &&
      Date.now() - startedAt < 1500 &&
      current.termination !== 'debug' &&
      current.screenName &&
      screenExists({ name: current.screenName }).exists
    ) {
      current.terminal = props.reattach()
      watchTerminal({ ...props, attempt: attempt + 1 })
      return
    }
    if (sessions.get(id) === current) sessions.delete(id)
    if (current.timer) clearTimeout(current.timer)
    const output = summarizeTerminalOutputForFailure(current.history)
    const terminated = current.termination === 'debug'
    current.clients.forEach((peer) => {
      if (peer.readyState === WebSocket.OPEN) {
        peer.send(
          JSON.stringify({
            type: 'exit',
            exitCode,
            ...(output ? { output } : {}),
            ...(terminated ? { terminated: true } : {}),
          }),
        )
        peer.close()
      }
    })
  })
}
