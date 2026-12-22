import { chmodSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import type { HttpServer, Plugin } from 'vite'
import { WebSocket, WebSocketServer } from 'ws'
import type { IPty } from 'node-pty'
import {
  findForegroundProcess,
  parseProcessList,
} from './foregroundProcess/foregroundProcess'
import {
  COMMAND_SETTLE_MS,
  noteCommandOutput,
  resolveCommand,
  startCommand,
  type PendingCommand,
} from './commandCompletion/commandCompletion'
import {
  trackTerminalProcess,
  type TerminalProcessActivity,
} from './processActivity/processActivity'
import {
  createTerminalProcesses,
  type TerminalProcessSession,
  type TerminalWorkspaceRoot,
} from './terminalProcesses/terminalProcesses'
import type { TerminalRuntime } from './terminalRuntime'
import { readPreviewEnvironment } from './previewEnvironment/previewEnvironment'
import { createEditorHelper } from '../inspector/createEditorHelper/createEditorHelper'
import {
  closeScreen,
  openScreen,
  screenAvailable,
  terminalScreenName,
} from './screenSessions/screenSessions'
import { summarizeTerminalOutputForFailure } from '../../modules/workspace/core/terminalFailureMessage/terminalFailureMessage'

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

type TerminalSession = {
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

const scriptParameter = (value: string | null): string | null =>
  value && /^[A-Za-z0-9:._-]{1,80}$/.test(value) ? value : null

export function terminalPlugin(props: {
  root: string
  /** Resolves the workspace a terminal session runs in; defaults to the root. */
  resolveWorkspaceRoot?: (id: string | null) => Promise<string>
  /** The project's checkouts, so listing terminals can find detached sessions. */
  listWorkspaces?: () => Promise<TerminalWorkspaceRoot[]>
  lifecycle?: TerminalRuntime
}): Plugin & { attach: (server: HttpServer) => void } {
  const editorHelper = createEditorHelper()
  const attach = (server: HttpServer) => {
    const sessions = new Map<string, TerminalSession>()
    const sessionSnapshot = (
      sessionId: string,
      session: TerminalSession,
    ): TerminalProcessSession => ({
      id: sessionId,
      workspaceId: session.workspaceId,
      pid: session.terminal.pid,
      clients: session.clients.size,
      startedAt: session.startedAt,
      script: session.script,
      preview: session.preview,
      title: session.activity?.title ?? null,
    })
    const terminateSession = (params: {
      sessionId: string
    }): TerminalProcessSession | null => {
      const session = sessions.get(params.sessionId)
      if (!session) return null
      const snapshot = sessionSnapshot(params.sessionId, session)
      session.termination = 'debug'
      if (session.screenName) closeScreen({ name: session.screenName })
      try {
        session.terminal.kill()
      } catch {
        /* Already exited. */
      }
      return snapshot
    }
    const processes = createTerminalProcesses({
      root: props.root,
      listWorkspaces: async () => {
        const root = { id: 'main', path: props.root, name: 'Main', branch: null }
        if (!props.listWorkspaces) return [root]
        const listed = await props.listWorkspaces().catch(() => [])
        return listed.length > 0 ? listed : [root]
      },
      listSessions: () =>
        [...sessions.entries()].map(([sessionId, session]) =>
          sessionSnapshot(sessionId, session),
        ),
      terminateSession,
    })
    if (props.lifecycle) props.lifecycle.processes = processes
    let processPollRunning = false
    const pollProcesses = () => {
      if (
        process.platform === 'win32' ||
        processPollRunning ||
        ![...sessions.values()].some((session) => session.clients.size > 0)
      )
        return
      processPollRunning = true
      execFile(
        'ps',
        ['-axo', 'pid=,ppid=,pgid=,tpgid=,tty=,command='],
        { timeout: 5000, maxBuffer: 4_000_000 },
        (error, output) => {
          processPollRunning = false
          if (error) return
          const { processes: processList } = parseProcessList({ output })
          sessions.forEach((session) => {
            if (!session.clients.size) return
            const { title } = findForegroundProcess({
              processes: processList,
              pid: session.terminal.pid,
              screenName: session.screenName,
            })
            if (session.command) {
              const resolved = resolveCommand({
                command: session.command,
                title,
                now: Date.now(),
              })
              session.command = resolved.command ?? undefined
              // It ran and ended between checks: report the idle shell so
              // the run is over, though its process was never seen.
              if (resolved.finished) {
                session.activity = { title: null, longRunning: false }
                session.clients.forEach((client) => {
                  if (client.readyState === WebSocket.OPEN)
                    client.send(
                      JSON.stringify({
                        type: 'process',
                        title: null,
                        longRunning: false,
                      }),
                    )
                })
                return
              }
            }
            const { activity, changed } = trackTerminalProcess({
              previous: session.activity,
              title,
              now: Date.now(),
            })
            if (!changed) return
            session.activity = activity
            session.clients.forEach((client) => {
              if (client.readyState === WebSocket.OPEN)
                client.send(
                  JSON.stringify({
                    type: 'process',
                    title: activity.title,
                    longRunning: activity.longRunning,
                  }),
                )
            })
          })
        },
      )
    }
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
          try {
            session.terminal.kill()
          } catch {
            /* Already exited. */
          }
          session.clients.forEach((client) => client.close())
        })
      }
    const sockets = new WebSocketServer({ noServer: true, maxPayload: 65536 })
    const upgrade = async (
      request: import('node:http').IncomingMessage,
      socket: import('node:stream').Duplex,
      head: Buffer,
    ): Promise<void> => {
      const url = new URL(request.url ?? '/', 'http://localhost')
      if (url.pathname !== '/api/workspace/terminal') return
      const id = url.searchParams.get('session')
      if (id && !/^[a-zA-Z0-9@._-]{1,120}$/.test(id)) {
        socket.destroy()
        return
      }
      let agentCenterUrl = ''
      try {
        const origin = new URL(request.headers.origin ?? '')
        if (
          origin.host !== request.headers.host ||
          !['127.0.0.1', 'localhost', '[::1]'].includes(origin.hostname)
        )
          throw new Error('Invalid origin')
        agentCenterUrl = origin.origin
      } catch {
        socket.destroy()
        return
      }
      const workspaceId = url.searchParams.get('workspace')
      if (workspaceId && !/^[a-zA-Z0-9_-]{1,80}$/.test(workspaceId)) {
        socket.destroy()
        return
      }
      let cwd = props.root
      if (props.resolveWorkspaceRoot) {
        try {
          cwd = await props.resolveWorkspaceRoot(workspaceId)
        } catch {
          socket.destroy()
          return
        }
      }
      const resumeOnly = url.searchParams.get('resume') === '1'
      const dimension = (value: string | null, fallback: number) => {
        if (!value || !/^\d+$/.test(value)) return fallback
        const number = Number(value)
        return number >= 2 && number <= 500 ? number : fallback
      }
      const cols = dimension(url.searchParams.get('cols'), 80)
      const rows = dimension(url.searchParams.get('rows'), 24)
      sockets.handleUpgrade(request, socket, head, (client) =>
        sockets.emit(
          'connection',
          client,
          id ?? randomUUID(),
          Boolean(id),
          resumeOnly,
          cols,
          rows,
          cwd,
          url.searchParams.get('preview') === '1',
          agentCenterUrl,
          workspaceId ?? 'main',
          scriptParameter(url.searchParams.get('script')),
          url.searchParams.get('restart') === '1',
          url.searchParams.get('fresh') === '1',
        ),
      )
    }
    server.on('upgrade', (request, socket, head) => {
      void upgrade(request, socket, head).catch(() => socket.destroy())
    })
    sockets.on(
      'connection',
      async (
        client: WebSocket,
        id: string,
        persistent: boolean,
        resumeOnly: boolean,
        cols: number,
        rows: number,
        cwd: string,
        preview: boolean,
        agentCenterUrl: string,
        workspaceId: string,
        script: string | null,
        restart: boolean,
        fresh: boolean,
      ) => {
        if (restart) processes.forget({ sessionId: id })
        // An explicit command run replaces whatever shell still holds this
        // session id. Reattaching would skip the command, so a dev server that
        // was stopped at its prompt would never start again.
        if (fresh && persistent) {
          const previous = sessions.get(id)
          if (previous) {
            sessions.delete(id)
            if (previous.timer) clearTimeout(previous.timer)
            try {
              previous.terminal.kill()
            } catch {
              /* Already exited. */
            }
          }
          if (screenAvailable().available)
            closeScreen({ name: terminalScreenName({ root: cwd, id }).name })
        }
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
        let session = sessions.get(id)
        let reattached = Boolean(session)
        let createdScreen: string | undefined
        try {
          let env = process.env
          if (!session && preview) {
            env = (await readPreviewEnvironment({ root: cwd, agentCenterUrl })).env
            if (client.readyState !== WebSocket.OPEN) return
            session = sessions.get(id)
            if (session) reattached = true
          }
          if (!session) {
            env = {
              ...env,
              CODE_EDITOR: editorHelper.path,
              AGENT_CENTER_INSPECTOR_URL: agentCenterUrl,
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
            if (screen && !screen.attached) createdScreen = screenName
            if (resumeOnly && !screen)
              throw new Error('The previous terminal session is no longer available.')
            reattached = screen?.attached ?? false
            const terminal = pty.spawn(screen?.executable ?? shell, screen?.args ?? [], {
              name: 'xterm-256color',
              cwd,
              cols,
              rows,
              env: { ...env, TERM: 'xterm-256color' } as Record<string, string>,
            })
            session = {
              terminal,
              clients: new Set(),
              history: '',
              cols,
              rows,
              cwd,
              screenName,
              workspaceId,
              startedAt: Date.now(),
              script,
              preview,
            }
            sessions.set(id, session)
            createdScreen = undefined
            const current = session
            terminal.onData((data) => {
              current.history = (current.history + data).slice(-1_000_000)
              if (current.command) {
                const noted = noteCommandOutput({
                  command: current.command,
                  data,
                  now: Date.now(),
                })
                current.command = noted.command
                // Check soon after the shell starts it, not at the next poll.
                if (noted.accepted)
                  setTimeout(pollProcesses, COMMAND_SETTLE_MS + 50).unref()
              }
              current.clients.forEach((peer) => {
                if (peer.readyState === WebSocket.OPEN)
                  peer.send(JSON.stringify({ type: 'data', data }))
              })
            })
            terminal.onExit(({ exitCode }) => {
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
        } catch (error) {
          if (createdScreen) closeScreen({ name: createdScreen })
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
        const current = session!
        if (current.timer) clearTimeout(current.timer)
        current.timer = undefined
        current.clients.add(client)
        client.send(JSON.stringify({ type: 'session', reattached }))
        if (current.activity)
          client.send(
            JSON.stringify({
              type: 'process',
              title: current.activity.title,
              longRunning: current.activity.longRunning,
            }),
          )
        pollProcesses()
        if (current.history)
          client.send(JSON.stringify({ type: 'data', data: current.history }))
        const terminal = current.terminal
        client.on('message', (message) => {
          try {
            const value: unknown = JSON.parse(message.toString())
            if (!value || typeof value !== 'object') return
            const input = value as Record<string, unknown>
            if (input.type === 'dispose') {
              processes.forget({ sessionId: id })
              if (sessions.get(id) === current) sessions.delete(id)
              if (current.timer) clearTimeout(current.timer)
              if (current.screenName) closeScreen({ name: current.screenName })
              try {
                terminal.kill()
              } catch {
                /* Already exited. */
              }
              return
            }
            if (
              input.type === 'input' &&
              typeof input.data === 'string' &&
              input.data.length <= 32768
            ) {
              current.command =
                startCommand({ data: input.data, now: Date.now() }) ?? current.command
              terminal.write(input.data)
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
                terminal.resize(cols, rows)
              }
            }
          } catch {
            /* Ignore malformed messages. */
          }
        })
        client.on('close', () => {
          current.clients.delete(client)
          if (current.clients.size === 0 && sessions.get(id) === current) {
            current.timer = setTimeout(
              () => {
                sessions.delete(id)
                try {
                  terminal.kill()
                } catch {
                  /* Already exited. */
                }
              },
              30 * 60 * 1000,
            )
            current.timer.unref()
          }
        })
        client.on('error', () => client.terminate())
      },
    )
    /*
     * Kill the pty clients when the process exits, not only when the HTTP
     * server closes cleanly. The screen sessions keep running; only their
     * `screen -r` clients go, so a restart does not leave them attached.
     */
    const killClients = (): void => {
      sessions.forEach((session) => {
        try {
          session.terminal.kill()
        } catch {
          /* Already exited. */
        }
      })
    }
    process.once('exit', killClients)
    server.on('close', () => {
      process.off('exit', killClients)
      sessions.forEach((session) => {
        if (session.timer) clearTimeout(session.timer)
        try {
          session.terminal.kill()
        } catch {
          /* Already exited. */
        }
      })
      sessions.clear()
      sockets.clients.forEach((client) => client.terminate())
      sockets.close()
      server.off('upgrade', upgrade)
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
