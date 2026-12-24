import { useState } from 'react'
import useSWR from 'swr'
import {
  selectWorkspace,
  useWorkspaces,
  type WorkspaceSummary,
} from '../../../../modules/workspace/lib/workspaceServers/workspaceServers'
import { useActiveWorkspaceId } from '../../../../modules/workspace/lib/workspaceScope/workspaceScope'
import { getProjectStartup } from '../../../../utils/project/projectStartup/projectStartup'
import { desktopBridge } from '../../../../utils/host/host/host'

/** The project and workspace names, the other projects, and switching workspaces. */
export function useTitleBarProjects(props: { outsideProject: boolean }) {
  const { outsideProject } = props
  const [projectError, setProjectError] = useState('')
  const [workspaceError, setWorkspaceError] = useState('')
  const activeWorkspaceId = useActiveWorkspaceId()
  const { data, error: loadError } = useWorkspaces()
  const { data: projects, error: projectsError } = useSWR(
    'desktop:projects',
    async () => (await desktopBridge()?.listProjects()) ?? { projects: [] },
  )
  const startup = getProjectStartup()
  const projectName = data?.name ?? startup?.projectName
  const currentPath =
    data?.workspaces.find((workspace) => workspace.main)?.path ?? startup?.projectPath
  const { data: logo } = useSWR(
    !outsideProject && data ? 'desktop:project-logo' : null,
    () => desktopBridge()?.projectLogo?.(),
  )
  const otherProjects = (projects?.projects ?? []).filter(
    (project) => project.path !== currentPath,
  )
  const projectFavicon = logo?.favicon
  const activeWorkspace = (data?.workspaces ?? []).find((workspace) =>
    activeWorkspaceId === 'main' ? workspace.main : workspace.id === activeWorkspaceId,
  )
  const workspaceName =
    activeWorkspace?.name ??
    (startup?.workspace?.workspaceId === activeWorkspaceId
      ? startup.workspace.workspaceName
      : 'Main')
  const chooseWorkspace = (workspace: WorkspaceSummary): void => {
    setWorkspaceError('')
    void selectWorkspace(workspace).catch((error: unknown) => {
      setWorkspaceError(error instanceof Error ? error.message : String(error))
    })
    const featureId = workspace.branch?.match(/^ac\/([a-z0-9-]+)\/feature$/)?.[1]
    window.location.hash = featureId
      ? `#/features/${featureId}/summary?agentFeature=${encodeURIComponent(featureId)}`
      : '#/workspace'
  }
  return {
    data,
    loadError,
    projects,
    projectsError,
    projectName,
    currentPath,
    otherProjects,
    projectFavicon,
    activeWorkspace,
    workspaceName,
    chooseWorkspace,
    projectError,
    setProjectError,
    workspaceError,
  }
}
