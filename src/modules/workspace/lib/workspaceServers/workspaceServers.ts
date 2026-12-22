import useSWR, { mutate } from 'swr'
import { useHostCapability } from '../../../../utils/host/host/hostCapabilities'

import { apiGet, apiPost } from '../../../../utils/api/api/api'
import {
  getActiveWorkspaceId,
  MAIN_WORKSPACE_ID,
  setActiveWorkspaceId,
} from '../workspaceScope/workspaceScope'

export type DevServerStatus = 'starting' | 'running' | 'stopped' | 'error'

export type WorkspaceDevServer = {
  workspaceId: string
  status: DevServerStatus
  port: number
  url: string
  startedAt: number | null
  message: string | null
  log: string
}

export type WorkspaceSummary = {
  id: string
  path: string
  branch: string | null
  name: string
  main: boolean
  lastModified: string | null
  dev: WorkspaceDevServer | null
}

export type WorkspacesResponse = {
  name: string
  baseUrl: string
  workspaces: WorkspaceSummary[]
}

const workspacesPath = '/api/project/workspaces'

const refreshWorkspaces = (): Promise<unknown> => mutate(workspacesPath)

/**
 * Workspaces plus their development servers. Polling is only worth it while a
 * server is booting, so the interval stops as soon as every one has settled.
 */
export function useWorkspaces(
  props: {
    /** Polls dev server status; readers of the list alone pass `false`. */
    live?: boolean
  } = {},
) {
  // Workspaces are Git worktrees, which stay on the Mac.
  const available = useHostCapability('sourceControl.read')
  const live = props.live ?? true
  return useSWR<WorkspacesResponse>(
    available ? workspacesPath : null,
    // A server without workspaces may answer without the list; treat it as empty.
    async (path: string) => {
      const response = await apiGet<Partial<WorkspacesResponse>>({ path })
      return { ...response, workspaces: response.workspaces ?? [] } as WorkspacesResponse
    },
    {
      refreshInterval: (data?: WorkspacesResponse) =>
        !live
          ? 0
          : data?.workspaces.some((workspace) => workspace.dev?.status === 'starting')
            ? 800
            : 5000,
      ...(live ? {} : { revalidateOnFocus: false }),
    },
  )
}

/** Moves Main's preview to a free port when another app holds its usual one. */
export async function moveMainPreviewPort(port: number): Promise<void> {
  await apiPost({ path: '/api/project/preview-port', body: { port } })
  await refreshWorkspaces().catch(() => undefined)
}

export async function startWorkspaceDevServer(workspaceId: string): Promise<void> {
  await apiPost({
    path: '/api/workspaces/dev-servers',
    body: { workspaceId, action: 'start' },
  })
  await refreshWorkspaces().catch(() => undefined)
}

export async function restartWorkspaceDevServer(workspaceId: string): Promise<void> {
  await apiPost({
    path: '/api/workspaces/dev-servers',
    body: { workspaceId, action: 'restart' },
  })
  await refreshWorkspaces().catch(() => undefined)
}

export async function stopWorkspaceDevServer(workspaceId: string): Promise<void> {
  await apiPost({
    path: '/api/workspaces/dev-servers',
    body: { workspaceId, action: 'stop' },
  })
  await refreshWorkspaces().catch(() => undefined)
}

/**
 * Selects a worktree and boots the development server that serves its code.
 * Main reuses the project's own server, so it only changes the selection.
 */
export async function selectWorkspace(workspace: WorkspaceSummary): Promise<void> {
  setActiveWorkspaceId(workspace.id)
  if (workspace.main) return
  try {
    await startWorkspaceDevServer(workspace.id)
  } catch {
    /* The Browser panel reports the failure and offers a retry. */
  }
}

export function activeWorkspace(
  data: WorkspacesResponse | undefined,
): WorkspaceSummary | undefined {
  const id = getActiveWorkspaceId()
  return data?.workspaces.find((workspace) =>
    id === MAIN_WORKSPACE_ID ? workspace.main : workspace.id === id,
  )
}
