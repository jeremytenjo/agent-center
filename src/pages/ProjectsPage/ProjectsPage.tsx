import { useState } from 'react'
import useSWR from 'swr'
import {
  ArrowRightIcon,
  FolderGit2Icon,
  FolderOpenIcon,
  PlusIcon,
} from 'lucide-react'

import { Button } from '../../components/ui/button'
import { PinStateIcon } from '../../components/ui/PinStateIcon'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../../components/ui/empty'
import { apiGet } from '../../utils/api'

type Project = {
  name: string
  path: string
  available: boolean
  favicon?: string
  pinned?: boolean
}

export function ProjectsPage(props: { onCurrentProject: () => void }) {
  const {
    data,
    error: loadError,
    isLoading,
    mutate,
  } = useSWR<{ projects: Project[] }>(
    'desktop:projects',
    async () => (await window.agentCenterDesktop?.listProjects()) ?? { projects: [] },
  )
  const { data: current } = useSWR<{ root: string }>('/api/health', (path: string) =>
    apiGet<{ root: string }>({ path }),
  )
  const projects = data?.projects ?? []
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const create = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await window.agentCenterDesktop?.createProject()
      await mutate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }
  const addExisting = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await window.agentCenterDesktop?.chooseProject()
      await mutate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }
  const open = async (path: string): Promise<void> => {
    if (path === current?.root) {
      props.onCurrentProject()
      return
    }
    setBusy(true)
    setError(null)
    try {
      await window.agentCenterDesktop?.openProject(path)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      setBusy(false)
    }
  }
  const setPinned = async (project: Project): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await window.agentCenterDesktop?.setProjectPinned(project.path, !project.pinned)
      await mutate()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className='min-h-screen bg-background text-foreground'>
      <header className='border-b border-border'>
        <div className='flex w-full flex-wrap items-center justify-between gap-4 px-6 py-5'>
          <div className='flex items-center gap-3'>
            <img src='/agent-center-logo.png' alt='' className='size-7' />
            <span className='font-medium'>Agent Center</span>
          </div>
          <div className='flex flex-wrap items-center gap-2'>
            <Button variant='outline' onClick={() => void addExisting()} disabled={busy}>
              <FolderOpenIcon data-icon='inline-start' />
              Add existing project
            </Button>
            <Button onClick={() => void create()} disabled={busy}>
              <PlusIcon data-icon='inline-start' />
              Create project
            </Button>
          </div>
        </div>
      </header>
      <main className='flex w-full flex-col gap-7 px-6 py-10'>
        <div className='flex flex-col gap-2'>
          <h1 className='text-3xl font-medium tracking-tight'>Projects</h1>
          <p className='text-sm text-muted-foreground'>
            Choose a project to open its agents and workspace.
          </p>
        </div>
        {error || loadError ? (
          <p role='alert' className='text-sm text-destructive'>
            {error ?? String(loadError)}
          </p>
        ) : null}
        {isLoading ? (
          <p role='status' className='text-sm text-muted-foreground'>
            Loading projects…
          </p>
        ) : projects.length === 0 ? (
          <Empty className='min-h-64 border'>
            <EmptyHeader>
              <EmptyMedia variant='icon'>
                <FolderGit2Icon />
              </EmptyMedia>
              <EmptyTitle>No projects yet</EmptyTitle>
              <EmptyDescription>
                Create a project or add an existing Git repository to get started.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className='grid gap-3 sm:grid-cols-2 xl:grid-cols-3'>
            {projects.map((project) => (
              <li key={project.path}>
                <Card
                  className='h-full cursor-pointer hover:bg-muted/40'
                  onClick={() => {
                    if (!busy && project.available) void open(project.path)
                  }}
                >
                  <CardHeader>
                    <div className='flex min-w-0 items-start gap-3'>
                      <span className='flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted'>
                        {project.favicon ? (
                          <img
                            src={project.favicon}
                            alt=''
                            className='size-full object-contain'
                          />
                        ) : (
                          <FolderGit2Icon
                            aria-hidden='true'
                            className='size-5 text-muted-foreground'
                          />
                        )}
                      </span>
                      <div className='min-w-0'>
                        <CardTitle>{project.name}</CardTitle>
                        <CardDescription className='break-all'>
                          {project.path}
                        </CardDescription>
                      </div>
                      <Button
                        variant='ghost'
                        size='icon'
                        className='ml-auto shrink-0'
                        aria-label={`${project.pinned ? 'Unpin' : 'Pin'} ${project.name}`}
                        title={project.pinned ? 'Unpin project' : 'Pin project'}
                        aria-pressed={project.pinned === true}
                        disabled={busy}
                        onClick={(event) => {
                          event.stopPropagation()
                          void setPinned(project)
                        }}
                      >
                        <PinStateIcon pinned={project.pinned === true} />
                      </Button>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <Button
                      variant='outline'
                      size='sm'
                      onClick={(event) => {
                        event.stopPropagation()
                        void open(project.path)
                      }}
                      disabled={busy || !project.available}
                    >
                      {project.available ? 'Open project' : 'Folder unavailable'}
                      <ArrowRightIcon data-icon='inline-end' />
                    </Button>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  )
}
