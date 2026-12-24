import type { WebSocket } from 'ws'

import { startCommand } from '../../commandCompletion/commandCompletion'
import { closeScreen } from '../../screenSessions/screenSessions'
import {
  killTerminal,
  type TerminalSession,
  type TerminalSessions,
} from '../terminalSession/terminalSession'

/** A session with no clients is ended after this long. */
const DETACHED_TTL_MS = 30 * 60 * 1000

/**
 * Connects a socket to a session: replays its state and history, forwards
 * input and resizes, and ends a session nobody returns to.
 */
export function attachTerminalClient(props: {
  id: string
  client: WebSocket
  session: TerminalSession
  sessions: TerminalSessions
  reattached: boolean
  pollProcesses: () => void
  forget: (props: { sessionId: string }) => void
}): void {
  const { id, client, session: current, sessions } = props
  if (current.timer) clearTimeout(current.timer)
  current.timer = undefined
  current.clients.add(client)
  client.send(JSON.stringify({ type: 'session', reattached: props.reattached }))
  if (current.activity)
    client.send(
      JSON.stringify({
        type: 'process',
        title: current.activity.title,
        longRunning: current.activity.longRunning,
      }),
    )
  props.pollProcesses()
  if (current.history)
    client.send(JSON.stringify({ type: 'data', data: current.history }))
  client.on('message', (message) => {
    try {
      const value: unknown = JSON.parse(message.toString())
      if (!value || typeof value !== 'object') return
      const input = value as Record<string, unknown>
      if (input.type === 'dispose') {
        props.forget({ sessionId: id })
        if (sessions.get(id) === current) sessions.delete(id)
        if (current.timer) clearTimeout(current.timer)
        if (current.screenName) closeScreen({ name: current.screenName })
        killTerminal(current)
        return
      }
      applyClientInput({ session: current, input })
    } catch {
      /* Ignore malformed messages. */
    }
  })
  client.on('close', () => {
    current.clients.delete(client)
    if (current.clients.size === 0 && sessions.get(id) === current) {
      current.timer = setTimeout(() => {
        sessions.delete(id)
        killTerminal(current)
      }, DETACHED_TTL_MS)
      current.timer.unref()
    }
  })
  client.on('error', () => client.terminate())
}

/** Writes typed input to the terminal and applies a valid resize. */
function applyClientInput(props: {
  session: TerminalSession
  input: Record<string, unknown>
}): void {
  const { session: current, input } = props
  if (
    input.type === 'input' &&
    typeof input.data === 'string' &&
    input.data.length <= 32768
  ) {
    current.command =
      startCommand({ data: input.data, now: Date.now() }) ?? current.command
    current.terminal.write(input.data)
  }
  if (
    input.type === 'resize' &&
    Number.isInteger(input.cols) &&
    Number.isInteger(input.rows) &&
    Number(input.cols) >= 2 &&
    Number(input.cols) <= 500 &&
    Number(input.rows) >= 2 &&
    Number(input.rows) <= 500
  ) {
    const cols = Number(input.cols)
    const rows = Number(input.rows)
    if (cols !== current.cols || rows !== current.rows) {
      current.cols = cols
      current.rows = rows
      current.terminal.resize(cols, rows)
    }
  }
}
