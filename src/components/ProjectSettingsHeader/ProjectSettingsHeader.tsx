import useSWR from 'swr'
import { FolderGit2Icon } from 'lucide-react'

import { apiGet } from '../../utils/api'

type WorkspacesResponse = {
  name: string
  workspaces: { path: string; main: boolean }[]
}

/**
 * The project settings header replaces the Agent Center identity with the
 * project's own name and logo, and removes the app navigation actions.
 */
export function ProjectSettingsHeader(props: { onHome: () => void }) {
  const { data } = useSWR<WorkspacesResponse>('/api/project/workspaces', (path: string) =>
    apiGet<WorkspacesResponse>({ path }),
  )
  const { data: projects } = useSWR(
    'desktop:projects',
    async () => (await window.agentCenterDesktop?.listProjects()) ?? { projects: [] },
  )
  const favicon = projects?.projects.find(
    (project) =>
      project.path === data?.workspaces.find((workspace) => workspace.main)?.path,
  )?.favicon
  return (
    <button
      type='button'
      onClick={props.onHome}
      className='flex min-w-0 items-center gap-2.5 rounded-lg text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
    >
      {favicon ? (
        <img
          src={favicon}
          alt=''
          aria-hidden='true'
          className='size-5 shrink-0 rounded-sm object-contain'
        />
      ) : (
        <FolderGit2Icon
          aria-hidden='true'
          className='size-5 shrink-0 text-muted-foreground'
        />
      )}
      <span className='truncate'>{data?.name ?? 'Project'}</span>
    </button>
  )
}
