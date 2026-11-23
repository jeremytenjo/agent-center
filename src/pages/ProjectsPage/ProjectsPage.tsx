import { useRef, useState } from 'react'
import useSWR from 'swr'
import { ArrowRightIcon, FolderGit2Icon, FolderOpenIcon, PlusIcon } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { PinStateIcon } from '../../components/ui/PinStateIcon'
import { Skeleton } from '../../components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table'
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
  const [opening, setOpening] = useState<Project | null>(null)
  const [search, setSearch] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const resultRefs = useRef(new Map<string, HTMLButtonElement>())
  const query = search.trim().toLowerCase()
  const matchingProjects = projects.filter((project) =>
    `${project.name} ${project.path}`.toLowerCase().includes(query),
  )
  const availableProjects = matchingProjects.filter((project) => project.available)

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
    setOpening(projects.find((project) => project.path === path) ?? null)
    try {
      await window.agentCenterDesktop?.openProject(path)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      setOpening(null)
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

  if (opening)
    return (
      <div className='min-h-screen bg-background text-foreground' aria-busy='true'>
        <header className='border-b border-border'>
          <div className='flex w-full flex-wrap items-center justify-between gap-4 px-6 py-5'>
            <nav aria-label='Breadcrumb' className='flex items-center gap-3'>
              <img src='/agent-center-logo.png' alt='' className='size-7' />
              <span>Home</span>
              <span aria-hidden='true'>/</span>
              <span aria-current='page'>{opening.name}</span>
            </nav>
            <div className='flex items-center gap-3' aria-hidden='true'>
              <Skeleton className='h-9 w-32 rounded-full' />
              <Skeleton className='size-9' />
            </div>
          </div>
        </header>
        <main className='flex w-full flex-col gap-7 px-6 py-10'>
          <h1 className='text-3xl font-medium tracking-tight'>Workspaces</h1>
          <p role='status' className='sr-only'>
            Opening {opening.name}…
          </p>
          <div className='overflow-hidden rounded-xl border border-border bg-card'>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Workspace</TableHead>
                  <TableHead>Branch</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[0, 1, 2].map((row) => (
                  <TableRow key={row}>
                    <TableCell>
                      <Skeleton className='h-4 w-32' />
                    </TableCell>
                    <TableCell>
                      <Skeleton className='h-4 w-40' />
                    </TableCell>
                    <TableCell>
                      <Skeleton className='h-4 w-48' />
                    </TableCell>
                    <TableCell>
                      <Skeleton className='h-4 w-16' />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </main>
      </div>
    )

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
        <Input
          ref={searchRef}
          type='search'
          aria-label='Search projects'
          placeholder='Search projects by name or path'
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-describedby='project-search-help'
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'ArrowDown' && availableProjects[0]) {
              event.preventDefault()
              resultRefs.current.get(availableProjects[0].path)?.focus()
            } else if (event.key === 'Enter' && availableProjects[0] && !busy) {
              event.preventDefault()
              void open(availableProjects[0].path)
            } else if (event.key === 'Escape' && search) {
              event.preventDefault()
              setSearch('')
            }
          }}
          className='max-w-md'
        />
        <p id='project-search-help' className='sr-only'>
          Press Down Arrow to focus results, Enter to open the first available project, or
          Escape to clear the search.
        </p>
        {!isLoading && query ? (
          <p role='status' className='sr-only'>
            {matchingProjects.length} matching projects
          </p>
        ) : null}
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
        ) : matchingProjects.length === 0 ? (
          <Empty className='min-h-64 border'>
            <EmptyHeader>
              <EmptyTitle>No matching projects</EmptyTitle>
              <EmptyDescription>Try a different name or path.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className='grid gap-3 sm:grid-cols-2 xl:grid-cols-3'>
            {matchingProjects.map((project) => (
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
                      ref={(element) => {
                        if (element) resultRefs.current.set(project.path, element)
                        else resultRefs.current.delete(project.path)
                      }}
                      variant='outline'
                      size='sm'
                      aria-label={
                        project.available
                          ? `Open ${project.name}`
                          : `${project.name} folder unavailable`
                      }
                      onKeyDown={(event) => {
                        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
                        event.preventDefault()
                        const index = availableProjects.findIndex(
                          (item) => item.path === project.path,
                        )
                        if (event.key === 'ArrowUp' && index === 0)
                          searchRef.current?.focus()
                        else {
                          const next =
                            availableProjects[
                              index + (event.key === 'ArrowDown' ? 1 : -1)
                            ]
                          if (next) resultRefs.current.get(next.path)?.focus()
                        }
                      }}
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
