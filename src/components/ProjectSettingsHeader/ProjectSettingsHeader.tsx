import useSWR from 'swr'
import { FolderGit2Icon } from 'lucide-react'

import { apiGet } from '@agent-center/utils/api/api/api'
import { desktopBridge } from '@agent-center/utils/host/host/host'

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
  const { data: logo } = useSWR('desktop:project-logo', () =>
    desktopBridge()?.projectLogo?.(),
  )
  const favicon = logo?.favicon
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
