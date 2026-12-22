import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import { FolderGit2Icon, FolderOpenIcon, PlusIcon, SearchIcon } from 'lucide-react'
import { cn } from 'cn'

import { GlobalHeaderActions } from '../../components/GlobalShell/GlobalShell'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { PinStateIcon } from '../../components/ui/PinStateIcon'
import { Card, CardDescription, CardHeader, CardTitle } from '../../components/ui/card'
import { EmptyState } from '../../components/ui/Ui'
import { apiGet } from '../../utils/api'
import { ProjectInitProgress } from '../../components/ProjectInitProgress/ProjectInitProgress'
import type { ProjectInitProgress as InitProgress } from '../../lib/projectInitialization/projectInitialization'
import { CreateProjectDialog } from './CreateProjectDialog/CreateProjectDialog'
import { ProviderOnboarding } from './ProviderOnboarding/ProviderOnboarding'
import { Alert, AlertDescription, AlertTitle } from '../../components/ui/alert'
import { desktopBridge } from '../../lib/host/host'
import { listHostProjects, type HostProject } from '../../lib/host/hostProjects'
import { usePhoneLayout } from '../../lib/host/usePhoneLayout'
import { phonePageScroller } from '../../components/PhoneLayout/phoneInsets'

type Project = HostProject

export function ProjectsPage(props: { onCurrentProject: () => void }) {
  const {
    data,
    error: loadError,
    isLoading,
    mutate,
  } = useSWR<{ projects: Project[] }>('host:projects', () => listHostProjects())
  const { data: current } = useSWR<{ root: string }>('/api/health', (path: string) =>
    apiGet<{ root: string }>({ path }),
  )
  const { data: logos, mutate: refreshLogos } = useSWR(
    data ? 'host:project-logos' : null,
    () => listHostProjects({ logos: true }),
  )
  const projects = (data?.projects ?? []).map((project) => ({
    ...project,
    favicon: logos?.projects.find((item) => item.key === project.key)?.favicon,
  }))
  // On the Mac the Projects page adds, creates and pins projects; behind the
  // phone gateway it only opens them.
  const manages = Boolean(desktopBridge())
  const phone = usePhoneLayout()
  const Content = phone ? 'div' : 'main'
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
      desktopBridge()?.onProjectInitProgress?.((progress) => setInitProgress(progress)),
    [],
  )
  // The Project Wheel's Add project and Add existing project buttons open
  // this page and start the matching flow.
  const addExistingRef = useRef<() => void>(() => undefined)
  useEffect(() => {
    const bridge = desktopBridge()
    const take = (): void =>
      void bridge
        ?.takeNewProjectRequest?.()
        .then((requested) => {
          if (requested === 'create') setCreateOpen(true)
          else if (requested === 'add-existing') addExistingRef.current()
        })
        .catch(() => undefined)
    take()
    return bridge?.onNewProjectRequest?.(take)
  }, [])
  const [search, setSearch] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const resultRefs = useRef(new Map<string, HTMLDivElement>())
  const query = search.trim().toLowerCase()
  const matchingProjects = projects.filter((project) =>
    `${project.name} ${project.path ?? ''}`.toLowerCase().includes(query),
  )
  const availableProjects = matchingProjects.filter((project) => project.available)

  const projectCreated = (project: { path: string; name: string }): void => {
    setCreateOpen(false)
    setCreatedProject(project)
    setError(null)
    setInitProgress(null)
    void mutate()
    void refreshLogos()
    void open({
      key: project.path,
      name: project.name,
      available: true,
      path: project.path,
    })
  }
  // A folder picked without Git waits here for one click on Initialize Git.
  const [needsGit, setNeedsGit] = useState<string | null>(null)
  const addExisting = async (initGit = false): Promise<void> => {
    setBusy(true)
    setError(null)
    setInitProgress(null)
    try {
      const desktop = desktopBridge()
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
  addExistingRef.current = () => void addExisting()
  const open = async (project: Project): Promise<void> => {
    // In the desktop app every project has its own window; the main process
    // focuses it when it is already open. Behind the phone gateway a project
    // is a page of its own. Otherwise this page belongs to the open project.
    if (project.href) {
      window.location.assign(project.href)
      return
    }
    const bridge = desktopBridge()
    const path = project.path
    if (!bridge || !path) {
      if (path && path === current?.root) props.onCurrentProject()
      return
    }
    setBusy(true)
    setError(null)
    try {
      await bridge.openProject(path)
      setCreatedProject((current) => (current?.path === path ? null : current))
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
      if (project.path)
        await desktopBridge()?.setProjectPinned(project.path, !project.pinned)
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
      className={cn(
        'flex flex-col bg-background text-foreground',
        phonePageScroller(phone),
      )}
    >
      {manages ? (
        <GlobalHeaderActions>
          <Button variant='outline' onClick={() => void addExisting()} disabled={busy}>
            <FolderOpenIcon data-icon='inline-start' />
            Add existing project
          </Button>
          <Button onClick={() => setCreateOpen(true)} disabled={busy}>
            <PlusIcon data-icon='inline-start' />
            Create project
          </Button>
        </GlobalHeaderActions>
      ) : null}
      <CreateProjectDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={projectCreated}
      />
      <Content
        className={cn(
          'flex w-full flex-col gap-5 p-4 md:gap-7 md:px-6 md:py-10',
          phone && 'pt-2',
        )}
      >
        {phone ? (
          <p className='text-sm text-muted-foreground'>
            Choose a project to open its agents and workspace.
          </p>
        ) : (
          <div className='flex flex-col gap-2'>
            <h1 className='text-2xl font-medium tracking-tight md:text-3xl'>Projects</h1>
            <p className='text-sm text-muted-foreground'>
              Choose a project to open its agents and workspace.
            </p>
          </div>
        )}
        {manages ? <ProviderOnboarding /> : null}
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
            if (
              (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
              availableProjects.length
            ) {
              event.preventDefault()
              const next =
                event.key === 'ArrowDown'
                  ? availableProjects[0]
                  : availableProjects.at(-1)
              if (next) resultRefs.current.get(next.key)?.focus()
            } else if (event.key === 'Enter' && availableProjects[0] && !busy) {
              event.preventDefault()
              void open(availableProjects[0])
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
                  onClick={() =>
                    void open({
                      key: createdProject.path,
                      name: createdProject.name,
                      available: true,
                      path: createdProject.path,
                    })
                  }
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
            body={
              manages
                ? 'Create a project or add an existing Git repository to get started.'
                : 'Open Agent Center on your Mac to add or create a project.'
            }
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
              <li key={project.key}>
                <Card
                  ref={(element) => {
                    if (element) resultRefs.current.set(project.key, element)
                    else resultRefs.current.delete(project.key)
                  }}
                  role='button'
                  tabIndex={project.available ? 0 : -1}
                  aria-disabled={busy || !project.available || undefined}
                  aria-label={
                    project.available
                      ? `Open ${project.name}`
                      : `${project.name} folder unavailable`
                  }
                  className={cn(
                    'group h-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                    project.available ? 'cursor-pointer hover:bg-muted/40' : 'opacity-60',
                  )}
                  onKeyDown={(event) => {
                    if (
                      event.target !== event.currentTarget ||
                      event.nativeEvent.isComposing
                    )
                      return
                    if (event.key === 'Escape') {
                      event.preventDefault()
                      searchRef.current?.focus()
                      return
                    }
                    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                      event.preventDefault()
                      const index = availableProjects.findIndex(
                        (item) => item.key === project.key,
                      )
                      if (event.key === 'ArrowUp' && index === 0)
                        searchRef.current?.focus()
                      else {
                        const next =
                          availableProjects[index + (event.key === 'ArrowDown' ? 1 : -1)]
                        if (next) resultRefs.current.get(next.key)?.focus()
                      }
                      return
                    }
                    if (
                      event.target === event.currentTarget &&
                      (event.key === 'Enter' || event.key === ' ')
                    ) {
                      event.preventDefault()
                      if (!busy && project.available) void open(project)
                    }
                  }}
                  onClick={() => {
                    if (!busy && project.available) void open(project)
                  }}
                >
                  <CardHeader>
                    <div className='flex min-w-0 items-center gap-3'>
                      <ProjectLogo favicon={project.favicon} />
                      <div className='min-w-0'>
                        <CardTitle>{project.name}</CardTitle>
                        {project.path ? (
                          <CardDescription className='break-all'>
                            {project.path}
                          </CardDescription>
                        ) : null}
                        {!project.available ? (
                          <p className='mt-1 text-xs text-muted-foreground'>
                            Folder unavailable
                          </p>
                        ) : null}
                      </div>
                      {manages ? (
                        <Button
                          variant='ghost'
                          size='icon'
                          className={cn(
                            'ml-auto shrink-0 transition-opacity',
                            // Unpinned cards show the pin on hover or focus; a pinned
                            // card keeps its filled pin so its state stays visible.
                            // Touch screens without hover always show it.
                            !project.pinned &&
                              '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100',
                          )}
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
                      ) : null}
                    </div>
                  </CardHeader>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </Content>
    </div>
  )
}

/** The project's logo; a missing one (the gateway answers 404) shows the folder icon. */
function ProjectLogo(props: { favicon?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  const src = props.favicon && props.favicon !== failed ? props.favicon : null
  return (
    <span className='flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted'>
      {src ? (
        <img
          src={src}
          alt=''
          className='size-full object-contain'
          onError={() => setFailed(src)}
        />
      ) : (
        <FolderGit2Icon aria-hidden='true' className='size-5 text-muted-foreground' />
      )}
    </span>
  )
}
