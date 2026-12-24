import type { TerminalProcess } from '../../../../../schemas/terminalProcess.schema'
import {
  findForegroundProcess,
  type ProcessEntry,
} from '../../../foregroundProcess/foregroundProcess'
import type { ScreenSession } from '../../../screenSessions/screenSessions'
import type {
  TerminalProcessSession,
  TerminalWorkspaceRoot,
} from '../../terminalProcesses'

/** The row for a terminal the running server holds. */
export const sessionView = (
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

/** The row for a screen session left from an earlier server. */
export const screenView = (params: {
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
    title: (title ?? (panelId === 'preview-dev' ? 'Preview dev server' : 'Shell')).slice(
      0,
      160,
    ),
    kind: panelId === 'preview-dev' ? 'preview' : 'terminal',
    status: attached ? 'running' : 'detached',
    pid: params.screen.pid,
    clients: 0,
    startedAt: null,
    terminatedAt: null,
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

export const compareProcesses = (left: TerminalProcess, right: TerminalProcess): number =>
  statusOrder[left.status] - statusOrder[right.status] ||
  left.workspaceName.localeCompare(right.workspaceName) ||
  left.title.localeCompare(right.title)
