import useSWR from 'swr'
import { PlusIcon, SettingsIcon } from 'lucide-react'

import { Button } from '../ui/button'
import { Skeleton } from '../ui/skeleton'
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
}) {
  const { data } = useSWR<WorkspacesResponse>('/api/project/workspaces', (path: string) =>
    apiGet<WorkspacesResponse>({ path }),
  )
  const name = data?.name ?? 'Project'
  const settings = props.current === 'settings'
  return (
    <header className='border-b border-border'>
      <div className='flex w-full flex-wrap items-center justify-between gap-4 px-6 py-5'>
        <nav aria-label='Breadcrumb' className='flex items-center gap-3'>
          <img src='/agent-center-logo.png' alt='' className='size-4 shrink-0 object-contain' />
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
                {data ? name : <Skeleton className='h-4 w-24' />}
              </button>
              <span aria-hidden='true'>/</span>
              <span aria-current='page'>Settings</span>
            </>
          ) : data ? (
            <span aria-current='page'>{name}</span>
          ) : (
            <Skeleton className='h-4 w-24' />
          )}
        </nav>
        <div className='flex items-center gap-3'>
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
            <SettingsIcon />
          </Button>
        </div>
      </div>
    </header>
  )
}
