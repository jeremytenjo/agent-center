import type { IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import type { HttpServer, Plugin } from 'vite'
import { WebSocket, WebSocketServer } from 'ws'

import {
  createTerminalProcesses,
  type TerminalProcesses,
  type TerminalWorkspaceRoot,
} from './terminalProcesses/terminalProcesses'
import type { TerminalRuntime } from './terminalRuntime'
import { createEditorHelper } from '../inspector/createEditorHelper/createEditorHelper'
import {
  closeScreen,
  screenAvailable,
  terminalScreenName,
} from './screenSessions/screenSessions'
import {
  killTerminal,
  sessionSnapshot,
  type TerminalConnection,
  type TerminalSessions,
} from './utils/terminalSession/terminalSession'
import { createTerminalProcessPoller } from './utils/terminalProcessPoller/terminalProcessPoller'
import { parseTerminalUpgrade } from './utils/terminalUpgrade/terminalUpgrade'
import { openTerminalSession } from './utils/openTerminalSession/openTerminalSession'
import { attachTerminalClient } from './utils/attachTerminalClient/attachTerminalClient'

type TerminalPluginProps = {
  root: string
  /** Resolves the workspace a terminal session runs in; defaults to the root. */
  resolveWorkspaceRoot?: (id: string | null) => Promise<string>
  /** The project's checkouts, so listing terminals can find detached sessions. */
  listWorkspaces?: () => Promise<TerminalWorkspaceRoot[]>
  lifecycle?: TerminalRuntime
}

export function terminalPlugin(
  props: TerminalPluginProps,
): Plugin & { attach: (server: HttpServer) => void } {
  const editorHelper = createEditorHelper()
  const attach = (server: HttpServer) => {
    const sessions: TerminalSessions = new Map()
    const processes = createSessionProcesses({ props, sessions })
    const pollProcesses = createTerminalProcessPoller(sessions)
    const processTimer = setInterval(pollProcesses, 2000)
    processTimer.unref()
    server.on('close', () => clearInterval(processTimer))
    if (props.lifecycle)
      props.lifecycle.stopWorkspace = (root) => {
        sessions.forEach((session, id) => {
          if (session.cwd !== root) return
          sessions.delete(id)
          if (session.timer) clearTimeout(session.timer)
          if (session.screenName) closeScreen({ name: session.screenName })
          killTerminal(session)
          session.clients.forEach((client) => client.close())
        })
      }
    const sockets = new WebSocketServer({ noServer: true, maxPayload: 65536 })
    const upgrade = async (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = new URL(request.url ?? '/', 'http://localhost')
      if (url.pathname !== '/api/workspace/terminal') return
      const connection = await parseTerminalUpgrade({
        request,
        url,
        root: props.root,
        resolveWorkspaceRoot: props.resolveWorkspaceRoot,
      })
      if (!connection) {
        socket.destroy()
        return
      }
      sockets.handleUpgrade(request, socket, head, (client) =>
        sockets.emit('connection', client, connection),
      )
    }
    const onUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
      void upgrade(request, socket, head).catch(() => socket.destroy())
    }
    server.on('upgrade', onUpgrade)
    sockets.on(
      'connection',
      async (client: WebSocket, connection: TerminalConnection) => {
        const { id } = connection
        if (connection.restart) processes.forget({ sessionId: id })
        if (connection.fresh && connection.persistent)
          replaceSession({ sessions, connection })
        const stopped = processes.terminated({ sessionId: id })
        if (stopped) {
          client.send(
            JSON.stringify({
              type: 'terminated',
              title: stopped.title,
              ...(stopped.terminatedAt ? { terminatedAt: stopped.terminatedAt } : {}),
            }),
          )
          client.close()
          return
        }
        let opened: Awaited<ReturnType<typeof openTerminalSession>>
        try {
          opened = await openTerminalSession({
            connection,
            client,
            sessions,
            editorHelperPath: editorHelper.path,
            pollProcesses,
          })
        } catch (error) {
          client.send(
            JSON.stringify({
              type: 'error',
              message:
                error instanceof Error ? error.message : 'Unable to start terminal',
            }),
          )
          client.close()
          return
        }
        if (!opened) return
        attachTerminalClient({
          id,
          client,
          ...opened,
          sessions,
          pollProcesses,
          forget: processes.forget,
        })
      },
    )
    /*
     * Kill the pty clients when the process exits, not only when the HTTP
     * server closes cleanly. The screen sessions keep running; only their
     * `screen -r` clients go, so a restart does not leave them attached.
     */
    const killClients = (): void => sessions.forEach(killTerminal)
    process.once('exit', killClients)
    server.on('close', () => {
      process.off('exit', killClients)
      sessions.forEach((session) => {
        if (session.timer) clearTimeout(session.timer)
        killTerminal(session)
      })
      sessions.clear()
      sockets.clients.forEach((client) => client.terminate())
      sockets.close()
      server.off('upgrade', onUpgrade)
    })
  }
  return {
    name: 'workspace-terminal',
    attach,
    configureServer(server) {
      if (server.httpServer) attach(server.httpServer)
    },
    configurePreviewServer(server) {
      attach(server.httpServer)
    },
  }
}

/** The terminal list over this server's sessions and the project's screens. */
function createSessionProcesses(props: {
  props: TerminalPluginProps
  sessions: TerminalSessions
}): TerminalProcesses {
  const { sessions } = props
  const plugin = props.props
  const processes = createTerminalProcesses({
    root: plugin.root,
    listWorkspaces: async () => {
      const root = { id: 'main', path: plugin.root, name: 'Main', branch: null }
      if (!plugin.listWorkspaces) return [root]
      const listed = await plugin.listWorkspaces().catch(() => [])
      return listed.length > 0 ? listed : [root]
    },
    listSessions: () =>
      [...sessions.entries()].map(([sessionId, session]) =>
        sessionSnapshot(sessionId, session),
      ),
    terminateSession: ({ sessionId }) => {
      const session = sessions.get(sessionId)
      if (!session) return null
      const snapshot = sessionSnapshot(sessionId, session)
      session.termination = 'debug'
      if (session.screenName) closeScreen({ name: session.screenName })
      killTerminal(session)
      return snapshot
    },
  })
  if (plugin.lifecycle) plugin.lifecycle.processes = processes
  return processes
}

/**
 * An explicit command run replaces whatever shell still holds this session
 * id. Reattaching would skip the command, so a dev server that was stopped at
 * its prompt would never start again.
 */
function replaceSession(props: {
  sessions: TerminalSessions
  connection: TerminalConnection
}) {
  const { sessions, connection } = props
  const previous = sessions.get(connection.id)
  if (previous) {
    sessions.delete(connection.id)
    if (previous.timer) clearTimeout(previous.timer)
    killTerminal(previous)
  }
  if (screenAvailable().available)
    closeScreen({
      name: terminalScreenName({ root: connection.cwd, id: connection.id }).name,
    })
}
