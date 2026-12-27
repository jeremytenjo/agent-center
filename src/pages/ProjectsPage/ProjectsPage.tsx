import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import useSWR from 'swr'
import { FolderGit2Icon, FolderOpenIcon, PlusIcon, SearchIcon } from 'lucide-react'
import { cn } from 'cn'

import { GlobalHeaderActions } from '../../app/shells/GlobalShell/GlobalShell'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { EmptyState } from '../../components/ui/Ui'
import { apiGet } from '../../utils/api/api/api'
import { CreateProjectDialog } from './CreateProjectDialog/CreateProjectDialog'
import { ProviderOnboarding } from './ProviderOnboarding/ProviderOnboarding'
import { focusProjectCard, ProjectCardList } from './ProjectCardList/ProjectCardList'
import { PhoneProjectSearch } from './PhoneProjectSearch/PhoneProjectSearch'
import { desktopBridge } from '../../utils/host/host/host'
import { listHostProjects, type HostProject } from '../../utils/host/host/hostProjects'
import { usePhoneLayout } from '../../utils/host/host/usePhoneLayout'
import { phonePageScroller } from '../../app/shells/PhoneLayout/phoneInsets'
import { useProjectActions } from './useProjectActions/useProjectActions'
import { ProjectNotices } from './ProjectNotices/ProjectNotices'

type Project = HostProject

/** The host's projects, with their logos and live agent counts once those load. */
function useHostProjectList() {
  const {
    data,
    error: loadError,
    isLoading,
    mutate,
  } = useSWR<{ projects: Project[] }>(
    'host:projects',
    () => listHostProjects({ counts: true }),
    { refreshInterval: 5000 },
  )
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
  return {
    projects,
    loadError,
    isLoading,
    mutate,
    refreshLogos,
    currentRoot: current?.root,
  }
}

export function ProjectsPage(props: { onCurrentProject: () => void }) {
  const { projects, loadError, isLoading, mutate, refreshLogos, currentRoot } =
    useHostProjectList()
  // On the Mac the Projects page adds, creates and pins projects; behind the
  // phone gateway it only opens them.
  const manages = Boolean(desktopBridge())
  const phone = usePhoneLayout()
  const Content = phone ? 'div' : 'main'
  const [createOpen, setCreateOpen] = useState(false)
  const actions = useProjectActions({
    currentRoot,
    onCurrentProject: props.onCurrentProject,
    reload: mutate,
    refreshLogos,
  })
  const { busy, addExisting, open } = actions
  // The Project Wheel's Add project and Add existing project buttons open
  // this page and start the matching flow.
  useNewProjectRequests({
    onCreate: () => setCreateOpen(true),
    onAddExisting: () => void addExisting(),
  })
  const [search, setSearch] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const query = search.trim().toLowerCase()
  const matchingProjects = projects.filter((project) =>
    `${project.name} ${project.path ?? ''}`.toLowerCase().includes(query),
  )
  const availableProjects = matchingProjects.filter((project) => project.available)

  const projectCreated = (project: { path: string; name: string }): void => {
    setCreateOpen(false)
    actions.projectCreated(project)
  }

  // The projects matching the search, or why there are none. On a phone the
  // page lists every project and the search sheet lists the matches.
  const results = (searching: boolean): ReactNode => (
    <ProjectResults
      isLoading={isLoading}
      manages={manages}
      projects={searching ? matchingProjects : projects}
      anyProjects={projects.length > 0}
      busy={busy}
      searchRef={searchRef}
      listRef={searching ? listRef : undefined}
      onOpen={(project) => void open(project)}
      onTogglePin={(project) => void actions.setPinned(project)}
    />
  )
  const searchField = (
    <ProjectSearchField
      search={search}
      setSearch={setSearch}
      searchRef={searchRef}
      listRef={listRef}
      availableProjects={availableProjects}
      busy={busy}
      phone={phone}
      onOpen={(project) => void open(project)}
    />
  )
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
        {phone ? null : (
          <div className='flex flex-col gap-2'>
            <h1 className='text-2xl font-medium tracking-tight md:text-3xl'>Projects</h1>
            <p className='text-sm text-muted-foreground'>
              Choose a project to open its agents and workspace.
            </p>
          </div>
        )}
        {manages ? <ProviderOnboarding /> : null}
        {phone ? (
          <PhoneProjectSearch
            field={searchField}
            fieldRef={searchRef}
            onClear={() => setSearch('')}
          >
            {results(true)}
          </PhoneProjectSearch>
        ) : (
          searchField
        )}
        <p id='project-search-help' className='sr-only'>
          Press Down Arrow to focus results, Enter to open the first available project, or
          Escape to clear the search.
        </p>
        {!isLoading && query ? (
          <p role='status' className='sr-only'>
            {matchingProjects.length} matching projects
          </p>
        ) : null}
        <ProjectNotices
          actions={actions}
          loadError={loadError}
          onRetry={() => mutate()}
        />
        {phone ? results(false) : results(query.length > 0)}
      </Content>
    </div>
  )
}

function ProjectResults(props: {
  isLoading: boolean
  manages: boolean
  projects: (Project & { favicon?: string })[]
  anyProjects: boolean
  busy: boolean
  searchRef: RefObject<HTMLInputElement | null>
  listRef?: RefObject<HTMLUListElement | null>
  onOpen: (project: Project) => void
  onTogglePin: (project: Project) => void
}) {
  const { manages } = props
  return props.isLoading ? (
    <p role='status' className='text-sm text-muted-foreground'>
      Loading projects…
    </p>
  ) : !props.anyProjects ? (
    <EmptyState
      icon={<FolderGit2Icon />}
      title='No projects yet'
      body={
        manages
          ? 'Create a project or add an existing Git repository to get started.'
          : 'Open Agent Center on your Mac to add or create a project.'
      }
    />
  ) : props.projects.length === 0 ? (
    <EmptyState
      icon={<SearchIcon />}
      title='No matching projects'
      body='Try a different name or path.'
    />
  ) : (
    <ProjectCardList
      projects={props.projects}
      busy={props.busy}
      manages={manages}
      searchRef={props.searchRef}
      listRef={props.listRef}
      onOpen={props.onOpen}
      onTogglePin={props.onTogglePin}
    />
  )
}

function useNewProjectRequests(props: {
  onCreate: () => void
  onAddExisting: () => void
}) {
  const handlers = useRef(props)
  handlers.current = props
  useEffect(() => {
    const bridge = desktopBridge()
    const take = (): void =>
      void bridge
        ?.takeNewProjectRequest?.()
        .then((requested) => {
          if (requested === 'create') handlers.current.onCreate()
          else if (requested === 'add-existing') handlers.current.onAddExisting()
        })
        .catch(() => undefined)
    take()
    return bridge?.onNewProjectRequest?.(take)
  }, [])
}

function ProjectSearchField(props: {
  search: string
  setSearch: (search: string) => void
  searchRef: RefObject<HTMLInputElement | null>
  listRef: RefObject<HTMLUListElement | null>
  availableProjects: Project[]
  busy: boolean
  phone: boolean
  onOpen: (project: Project) => void
}) {
  const { search, setSearch, searchRef, listRef, availableProjects, busy, phone } = props
  return (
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
          focusProjectCard(listRef.current, event.key === 'ArrowDown' ? 'first' : 'last')
        } else if (event.key === 'Enter' && availableProjects[0] && !busy) {
          event.preventDefault()
          props.onOpen(availableProjects[0])
        } else if (event.key === 'Escape' && search) {
          event.preventDefault()
          setSearch('')
        }
      }}
      className={phone ? 'h-10 text-base' : 'max-w-md'}
      autoFocus={phone}
    />
  )
}
