import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import {
  ArrowRightIcon,
  FolderGit2Icon,
  FolderOpenIcon,
  PlusIcon,
  PenLineIcon,
  SearchIcon,
  SettingsIcon,
} from 'lucide-react'

import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { PinStateIcon } from '../../components/ui/PinStateIcon'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { EmptyState } from '../../components/ui/Ui'
import { apiGet } from '../../utils/api'
import { ProjectInitProgress } from '../../components/ProjectInitProgress/ProjectInitProgress'
import type { ProjectInitProgress as InitProgress } from '../../lib/projectInitialization/projectInitialization'
import { CreateProjectDialog } from './CreateProjectDialog/CreateProjectDialog'
import { ProviderOnboarding } from './ProviderOnboarding/ProviderOnboarding'
import { Alert, AlertDescription, AlertTitle } from '../../components/ui/alert'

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
  const { data: logos, mutate: refreshLogos } = useSWR(
    data ? 'desktop:project-logos' : null,
    () => window.agentCenterDesktop?.listProjects({ logos: true }),
  )
  const projects = (data?.projects ?? []).map((project) => ({
    ...project,
    favicon: logos?.projects.find((item) => item.path === project.path)?.favicon,
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [initProgress, setInitProgress] = useState<InitProgress | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [createdProject, setCreatedProject] = useState<{
    path: string
    name: string
  } | null>(null)
  useEffect(
    () =>
      window.agentCenterDesktop?.onProjectInitProgress?.((progress) =>
        setInitProgress(progress),
      ),
    [],
  )
  const [search, setSearch] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const resultRefs = useRef(new Map<string, HTMLButtonElement>())
  const query = search.trim().toLowerCase()
  const matchingProjects = projects.filter((project) =>
    `${project.name} ${project.path}`.toLowerCase().includes(query),
  )
  const availableProjects = matchingProjects.filter((project) => project.available)

  const projectCreated = (project: { path: string; name: string }): void => {
    setCreateOpen(false)
    setCreatedProject(project)
    setError(null)
    setInitProgress(null)
    void mutate()
    void refreshLogos()
    void open(project.path)
  }
  // A folder picked without Git waits here for one click on Initialize Git.
  const [needsGit, setNeedsGit] = useState<string | null>(null)
  const addExisting = async (initGit = false): Promise<void> => {
    setBusy(true)
    setError(null)
    setInitProgress(null)
    try {
      const desktop = window.agentCenterDesktop
      const result = initGit
        ? await desktop?.initGitAndOpenProject?.()
        : await desktop?.chooseProject()
      setNeedsGit(result && result.status === 'needs-git' ? result.name : null)
      await mutate()
      void refreshLogos()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }
  const open = async (path: string): Promise<void> => {
    // In the desktop app every project has its own window; the main process
    // focuses it when it is already open. Without it, this page belongs to
    // the open project.
    if (!window.agentCenterDesktop) {
      if (path === current?.root) props.onCurrentProject()
      return
    }
    setBusy(true)
    setError(null)
    try {
      await window.agentCenterDesktop.openProject(path)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }
  const setPinned = async (project: Project): Promise<void> => {
    setBusy(true)
    setError(null)
    try {
      await window.agentCenterDesktop?.setProjectPinned(project.path, !project.pinned)
      await mutate()
      void refreshLogos()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className={
        window.agentCenterDesktop
          ? 'h-full overflow-y-auto bg-background text-foreground'
          : 'min-h-screen bg-background text-foreground'
      }
    >
      <header className='border-b border-border'>
        <div className='flex w-full flex-wrap items-center justify-between gap-4 px-6 py-5'>
          <div className='flex items-center gap-3'>
            <img
              src='/agent-center-logo.png'
              alt=''
              className='size-7 shrink-0 object-contain'
            />
            <span className='font-medium'>Agent Center</span>
          </div>
          <div className='flex flex-wrap items-center gap-2'>
            <Button variant='outline' asChild>
              <a href='#/content-studio'>
                <PenLineIcon data-icon='inline-start' />
                Content Studio
              </a>
            </Button>
            <Button variant='outline' asChild>
              <a href='#/settings/ai-providers'>
                <SettingsIcon data-icon='inline-start' />
                Settings
              </a>
            </Button>
            <Button variant='outline' onClick={() => void addExisting()} disabled={busy}>
              <FolderOpenIcon data-icon='inline-start' />
              Add existing project
            </Button>
            <Button
              onClick={() => setCreateOpen(true)}
              disabled={busy || !window.agentCenterDesktop}
            >
              <PlusIcon data-icon='inline-start' />
              Create project
            </Button>
          </div>
        </div>
      </header>
      <CreateProjectDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={projectCreated}
      />
      <main className='flex w-full flex-col gap-7 px-6 py-10'>
        <div className='flex flex-col gap-2'>
          <h1 className='text-3xl font-medium tracking-tight'>Projects</h1>
          <p className='text-sm text-muted-foreground'>
            Choose a project to open its agents and workspace.
          </p>
        </div>
        <ProviderOnboarding />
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
        {initProgress ? (
          <ProjectInitProgress
            progress={initProgress}
            onDismiss={() => setInitProgress(null)}
          />
        ) : null}
        {needsGit ? (
          <Alert>
            <AlertTitle>{needsGit} isn’t a Git repository yet</AlertTitle>
            <AlertDescription className='flex flex-col items-start gap-2'>
              <p className='text-pretty'>
                Agent Center uses Git for branches, worktrees, and features. Initialize
                Git runs git init in the folder; your files stay uncommitted.
              </p>
              <div className='flex flex-wrap gap-2'>
                <Button size='sm' disabled={busy} onClick={() => void addExisting(true)}>
                  {busy ? 'Opening…' : 'Initialize Git and open'}
                </Button>
                <Button size='sm' variant='ghost' onClick={() => setNeedsGit(null)}>
                  Cancel
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : null}
        {createdProject ? (
          <Alert>
            <AlertTitle>Created {createdProject.name}</AlertTitle>
            <AlertDescription>
              <div className='flex flex-wrap gap-2'>
                <Button
                  size='sm'
                  disabled={busy}
                  onClick={() => void open(createdProject.path)}
                >
                  {busy ? 'Opening…' : 'Open project'}
                </Button>
                <Button size='sm' variant='ghost' onClick={() => setCreatedProject(null)}>
                  Dismiss
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : null}
        {/* The progress card already shows an add or create failure. */}
        {(error && !(initProgress?.error && error.includes(initProgress.error))) ||
        loadError ? (
          <p role='alert' className='text-sm text-destructive'>
            {error ?? String(loadError)}
          </p>
        ) : null}
        {isLoading ? (
          <p role='status' className='text-sm text-muted-foreground'>
            Loading projects…
          </p>
        ) : projects.length === 0 ? (
          <EmptyState
            icon={<FolderGit2Icon />}
            title='No projects yet'
            body='Create a project or add an existing Git repository to get started.'
          />
        ) : matchingProjects.length === 0 ? (
          <EmptyState
            icon={<SearchIcon />}
            title='No matching projects'
            body='Try a different name or path.'
          />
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
