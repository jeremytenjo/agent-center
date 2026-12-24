import { WebSocket } from 'ws'
import type { IPty } from 'node-pty'

import type { PendingCommand } from '../../commandCompletion/commandCompletion'
import type { TerminalProcessActivity } from '../../processActivity/processActivity'
import type { TerminalProcessSession } from '../../terminalProcesses/terminalProcesses'

export type TerminalSession = {
  terminal: IPty
  clients: Set<WebSocket>
  history: string
  cols: number
  rows: number
  screenName?: string
  timer?: ReturnType<typeof setTimeout>
  cwd: string
  workspaceId: string
  startedAt: number
  script: string | null
  preview: boolean
  activity?: TerminalProcessActivity
  /** A command line sent in one piece, until its end is known. */
  command?: PendingCommand
  termination?: 'debug'
}

export type TerminalSessions = Map<string, TerminalSession>

/** What a terminal socket asked for, validated from its upgrade request. */
export type TerminalConnection = {
  id: string
  persistent: boolean
  resumeOnly: boolean
  cols: number
  rows: number
  cwd: string
  preview: boolean
  agentCenterUrl: string
  workspaceId: string
  script: string | null
  restart: boolean
  fresh: boolean
}

export function killTerminal(session: Pick<TerminalSession, 'terminal'>): void {
  try {
    session.terminal.kill()
  } catch {
    /* Already exited. */
  }
}

/** Sends a message to every open client of a session. */
export function sendToClients(props: {
  session: TerminalSession
  message: unknown
}): void {
  const data = JSON.stringify(props.message)
  props.session.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN) client.send(data)
  })
}

export function sessionSnapshot(
  sessionId: string,
  session: TerminalSession,
): TerminalProcessSession {
  return {
    id: sessionId,
    workspaceId: session.workspaceId,
    pid: session.terminal.pid,
    clients: session.clients.size,
    startedAt: session.startedAt,
    script: session.script,
    preview: session.preview,
    title: session.activity?.title ?? null,
  }
}
