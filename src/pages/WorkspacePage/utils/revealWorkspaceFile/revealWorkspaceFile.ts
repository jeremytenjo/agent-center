import { apiGet } from '../../../../utils/api/api/api'
import { desktopBridge } from '../../../../utils/host/host/host'
import type { WorkspacesResponse } from '../../../../modules/workspace/lib/workspaceServers/workspaceServers'

/** The Finder / Explorer label for revealing a file, or null outside the desktop app. */
export function revealFileLabel(): string | null {
  const desktop = desktopBridge()
  if (!desktop?.revealProject) return null
  return desktop.isMac ? 'Open in Finder' : 'Show in folder'
}

/**
 * Turns a workspace-relative file path into what the desktop host reveals: a
 * path relative to the project root, or the absolute path of a file in an
 * agent worktree, which lives in the project's app data folder. The host
 * refuses anything outside both.
 */
export function projectRelativePath(props: {
  path: string
  workspaceId: string
  workspaces: { id: string; path: string; main: boolean }[]
}): string {
  if (props.workspaceId === 'main') return props.path
  const workspace = props.workspaces.find((item) => item.id === props.workspaceId)
  if (!workspace) throw new Error('That workspace is no longer available.')
  if (workspace.main) return props.path
  const main = props.workspaces.find((item) => item.main)
  const root = main?.path.replace(/\/+$/, '')
  if (root && workspace.path.startsWith(`${root}/`))
    return `${workspace.path.slice(root.length + 1)}/${props.path}`
  return `${workspace.path.replace(/\/+$/, '')}/${props.path}`
}

/** Highlights a workspace file in Finder / Explorer through the desktop host. */
export async function revealWorkspaceFile(props: {
  path: string
  workspaceId: string
}): Promise<void> {
  const desktop = desktopBridge()
  if (!desktop?.revealProject) return
  const workspaces =
    props.workspaceId === 'main'
      ? []
      : (await apiGet<WorkspacesResponse>({ path: '/api/project/workspaces' })).workspaces
  await desktop.revealProject(projectRelativePath({ ...props, workspaces }))
}
