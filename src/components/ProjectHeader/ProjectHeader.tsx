import useSWR from 'swr'
import { FolderGit2Icon, PlusIcon } from 'lucide-react'

import { Button } from '../ui/button'
import { apiGet } from '../../utils/api'

type WorkspacesResponse = {
  name: string
  workspaces: { path: string; main: boolean }[]
}

/** Shared project header used by the project home and project settings pages. */
export function ProjectHeader(props: {
  current: 'workspace' | 'settings'
  onProjects: () => void
  onHome: () => void
  onNewFeature: () => void
  onSettings: () => void
  onWorkspace?: () => void
}) {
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
  const name = data?.name ?? 'Project'
  const settings = props.current === 'settings'
  return (
    <header className='border-b border-border'>
      <div className='flex w-full flex-wrap items-center justify-between gap-4 px-6 py-5'>
        <nav aria-label='Breadcrumb' className='flex items-center gap-3'>
          <img src='/agent-center-logo.png' alt='' className='size-7' />
          <button
            type='button'
            onClick={props.onProjects}
            className='rounded-sm hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring'
          >
            Home
          </button>
          <span aria-hidden='true'>/</span>
          {settings ? (
            <>
              <button
                type='button'
                onClick={props.onHome}
                className='rounded-sm hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring'
              >
                {name}
              </button>
              <span aria-hidden='true'>/</span>
              <span aria-current='page'>Settings</span>
            </>
          ) : (
            <span aria-current='page'>{name}</span>
          )}
        </nav>
        <div className='flex items-center gap-3'>
          {props.onWorkspace ? (
            <Button variant='outline' onClick={props.onWorkspace}>
              Workspace
            </Button>
          ) : null}
          <Button onClick={props.onNewFeature}>
            <PlusIcon data-icon='inline-start' />
            New feature
          </Button>
          <Button
            variant='ghost'
            size='icon'
            aria-label='Project settings'
            title='Project settings'
            aria-current={settings ? 'page' : undefined}
            onClick={props.onSettings}
          >
            {favicon ? (
              <img src={favicon} alt='' className='size-full rounded-md object-contain' />
            ) : (
              <FolderGit2Icon />
            )}
          </Button>
        </div>
      </div>
    </header>
  )
}
