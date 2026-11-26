import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

import type { TerminalProcess } from '../../../schemas/terminalProcess.schema'
import {
  findForegroundProcess,
  parseProcessList,
  type ProcessEntry,
} from '../foregroundProcess/foregroundProcess'
import {
  closeScreen,
  listScreenSessions,
  parseTerminalScreenName,
  terminalScreenHash,
  type ScreenSession,
} from '../screenSessions/screenSessions'

const exec = promisify(execFile)

/** How long a terminated session stays listed and remembered. */
const terminatedTtlMs = 30 * 60 * 1000
const maxTerminatedSessions = 50

/** A terminal the running server holds open. */
export type TerminalProcessSession = {
  id: string
  workspaceId: string
  pid: number
  clients: number
  startedAt: number
  script: string | null
  preview: boolean
  title: string | null
}

export type TerminalWorkspaceRoot = {
  id: string
  path: string
  name: string
  branch: string | null
}

/** The terminal state the API and the terminal sockets share. */
export type TerminalProcesses = {
  available: true
  list: () => Promise<TerminalProcess[]>
  terminate: (props: { sessionId: string }) => Promise<{ process: TerminalProcess }>
  /** A terminated session to show a reconnecting terminal tab instead of respawning. */
  terminated: (props: { sessionId: string }) => TerminalProcess | null
  /** A client asked to restart the session, so the termination no longer applies. */
  forget: (props: { sessionId: string }) => void
}

export class TerminalProcessNotFoundError extends Error {
  constructor() {
    super('That terminal process is no longer running.')
    this.name = 'TerminalProcessNotFoundError'
  }
}

type ListScreenSessions = () => { screens: ScreenSession[] }

export function createTerminalProcesses(props: {
  root: string
  listWorkspaces: () => Promise<TerminalWorkspaceRoot[]>
  listSessions: () => TerminalProcessSession[]
  /** Ends a session the server holds; returns it so the row can be recorded. */
  terminateSession: (props: { sessionId: string }) => TerminalProcessSession | null
  /** Test seams; production uses the screen CLI and `ps`. */
  listScreens?: ListScreenSessions
  closeScreen?: (props: { name: string }) => void
  listProcesses?: () => Promise<ProcessEntry[]>
  now?: () => number
}): TerminalProcesses {
  const terminated = new Map<string, { at: number; process: TerminalProcess }>()
  const now = (): number => (props.now ? props.now() : Date.now())
  const listScreens = props.listScreens ?? listScreenSessions
  const close = props.closeScreen ?? closeScreen
  const listProcesses = props.listProcesses ?? readProcesses

  const pruneTerminated = (): void => {
    const at = now()
    terminated.forEach((entry, sessionId) => {
      if (at - entry.at > terminatedTtlMs) terminated.delete(sessionId)
    })
  }

  const remember = (entry: { process: TerminalProcess }): void => {
    const at = now()
    terminated.delete(entry.process.id)
    terminated.set(entry.process.id, { at, process: entry.process })
    while (terminated.size > maxTerminatedSessions) {
      const oldest = terminated.keys().next().value
      if (oldest === undefined) break
      terminated.delete(oldest)
    }
  }

  /** Root hashing uses git, so the map lasts a few seconds of polling. */
  let workspaceCache: {
    at: number
    byId: Map<string, TerminalWorkspaceRoot>
    byHash: Map<string, TerminalWorkspaceRoot>
  } | null = null
  const resolveWorkspaces = async (): Promise<{
    byId: Map<string, TerminalWorkspaceRoot>
    byHash: Map<string, TerminalWorkspaceRoot>
  }> => {
    const at = now()
    if (workspaceCache && at - workspaceCache.at < 5000) return workspaceCache
    const listed = await props.listWorkspaces().catch(() => [])
    const roots =
      listed.length > 0
        ? listed
        : [{ id: 'main', path: props.root, name: 'Main', branch: null }]
    const byId = new Map<string, TerminalWorkspaceRoot>()
    const byHash = new Map<string, TerminalWorkspaceRoot>()
    roots.forEach((workspace) => {
      byId.set(workspace.id, workspace)
      try {
        byHash.set(terminalScreenHash({ root: workspace.path }).hash, workspace)
      } catch {
        /* A worktree that is already gone cannot own a screen. */
      }
    })
    workspaceCache = { at, byId, byHash }
    return workspaceCache
  }

  const sessionView = (
    session: TerminalProcessSession,
    workspaces: { byId: Map<string, TerminalWorkspaceRoot> },
  ): TerminalProcess => ({
    id: session.id,
    workspaceId: session.workspaceId,
    workspaceName: workspaceName({
      workspaceId: session.workspaceId,
      workspace: workspaces.byId.get(session.workspaceId),
    }),
    title: sessionTitle({ session }),
    kind: session.preview ? 'preview' : session.script ? 'script' : 'terminal',
    status: session.clients > 0 ? 'running' : 'detached',
    pid: session.pid > 0 ? session.pid : null,
    clients: session.clients,
    startedAt: new Date(session.startedAt).toISOString(),
    terminatedAt: null,
  })

  const screenView = (params: {
    screen: ScreenSession
    sessionId: string
    workspace: TerminalWorkspaceRoot
    processes: ProcessEntry[]
  }): TerminalProcess => {
    const panelId = params.sessionId.includes('@')
      ? params.sessionId.slice(0, params.sessionId.lastIndexOf('@'))
      : params.sessionId
    const title = findForegroundProcess({
      processes: params.processes,
      pid: params.screen.pid,
      screenName: params.screen.name,
    }).title
    const attached = /^Attached/i.test(params.screen.state)
    return {
      id: params.sessionId,
      workspaceId: params.workspace.id,
      workspaceName: params.workspace.name.slice(0, 120),
      title: (
        title ?? (panelId === 'preview-dev' ? 'Preview dev server' : 'Shell')
      ).slice(0, 160),
      kind: panelId === 'preview-dev' ? 'preview' : 'terminal',
      status: attached ? 'running' : 'detached',
      pid: params.screen.pid,
      clients: 0,
      startedAt: null,
      terminatedAt: null,
    }
  }

  const list = async (): Promise<TerminalProcess[]> => {
    pruneTerminated()
    const workspaces = await resolveWorkspaces()
    const rows = new Map<string, TerminalProcess>()
    props.listSessions().forEach((session) => {
      if (terminated.has(session.id)) return
      rows.set(session.id, sessionView(session, workspaces))
    })
    const { screens } = listScreens()
    const liveScreens = screens.filter((screen) => !/^Dead/i.test(screen.state))
    if (liveScreens.length > 0) {
      const processes = await listProcesses()
      liveScreens.forEach((screen) => {
        const parsed = parseTerminalScreenName({ name: screen.name })
        if (!parsed) return
        const workspace = workspaces.byHash.get(parsed.hash)
        if (!workspace) return
        if (rows.has(parsed.sessionId) || terminated.has(parsed.sessionId)) return
        rows.set(
          parsed.sessionId,
          screenView({
            screen,
            sessionId: parsed.sessionId,
            workspace,
            processes,
          }),
        )
      })
    }
    const terminatedRows = [...terminated.values()].map((entry) => entry.process)
    return [...rows.values(), ...terminatedRows].sort(compareProcesses)
  }

  const terminate = async (params: {
    sessionId: string
  }): Promise<{ process: TerminalProcess }> => {
    pruneTerminated()
    const workspaces = await resolveWorkspaces()
    const session = props.terminateSession({ sessionId: params.sessionId })
    if (session) {
      const view: TerminalProcess = {
        ...sessionView(session, workspaces),
        status: 'terminated',
        clients: 0,
        terminatedAt: new Date(now()).toISOString(),
      }
      remember({ process: view })
      return { process: view }
    }
    const { screens } = listScreens()
    const screen = screens.find((candidate) => {
      if (/^Dead/i.test(candidate.state)) return false
      const parsed = parseTerminalScreenName({ name: candidate.name })
      return parsed?.sessionId === params.sessionId && workspaces.byHash.has(parsed.hash)
    })
    if (!screen) throw new TerminalProcessNotFoundError()
    const parsed = parseTerminalScreenName({ name: screen.name })
    const workspace = parsed ? workspaces.byHash.get(parsed.hash) : undefined
    if (!workspace) throw new TerminalProcessNotFoundError()
    close({ name: screen.name })
    const view: TerminalProcess = {
      ...screenView({
        screen,
        sessionId: params.sessionId,
        workspace,
        processes: await listProcesses(),
      }),
      status: 'terminated',
      clients: 0,
      terminatedAt: new Date(now()).toISOString(),
    }
    remember({ process: view })
    return { process: view }
  }

  const terminatedView = (params: { sessionId: string }): TerminalProcess | null => {
    pruneTerminated()
    return terminated.get(params.sessionId)?.process ?? null
  }

  return {
    available: true,
    list,
    terminate,
    terminated: terminatedView,
    forget: (params) => {
      terminated.delete(params.sessionId)
    },
  }
}

const workspaceName = (params: {
  workspaceId: string
  workspace?: TerminalWorkspaceRoot
}): string =>
  (
    params.workspace?.name ??
    (params.workspaceId === 'main' ? 'Main' : params.workspaceId)
  )
    .trim()
    .slice(0, 120) || 'Main'

const sessionTitle = (params: { session: TerminalProcessSession }): string => {
  const title =
    params.session.title?.trim() ||
    (params.session.preview
      ? 'Preview dev server'
      : params.session.script
        ? `npm run ${params.session.script}`
        : 'Shell')
  return title.slice(0, 160)
}

const statusOrder: Record<TerminalProcess['status'], number> = {
  running: 0,
  detached: 1,
  terminated: 2,
}

const compareProcesses = (left: TerminalProcess, right: TerminalProcess): number =>
  statusOrder[left.status] - statusOrder[right.status] ||
  left.workspaceName.localeCompare(right.workspaceName) ||
  left.title.localeCompare(right.title)

async function readProcesses(): Promise<ProcessEntry[]> {
  if (process.platform === 'win32') return []
  try {
    const { stdout } = await exec(
      'ps',
      ['-axo', 'pid=,ppid=,pgid=,tpgid=,tty=,command='],
      { timeout: 5000, maxBuffer: 4_000_000 },
    )
    return parseProcessList({ output: stdout }).processes
  } catch {
    return []
  }
}
