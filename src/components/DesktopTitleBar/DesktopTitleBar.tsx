import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CheckIcon, EllipsisIcon, MessageSquareIcon, PlusIcon } from 'lucide-react'
import { PinStateIcon } from '../ui/PinStateIcon'
import { ProviderUsageStatus } from '../ProviderUsageStatus/ProviderUsageStatus'
import { HostUpdateControls } from '../HostUpdateControls/HostUpdateControls'
import { HostUpdateButton } from '../HostUpdateButton/HostUpdateButton'
import { BuildBadge } from '../BuildBadge/BuildBadge'
import useSWR from 'swr'

import { useHashRoute } from '../../hooks/useHashRoute'
import { withAgentCenterParams } from '../../lib/agentFeatureUrl'
import { cn } from 'cn'
import { Breadcrumbs, type BreadcrumbItem } from '../Breadcrumbs/Breadcrumbs'
import {
  selectWorkspace,
  useWorkspaces,
  type WorkspaceSummary,
} from '../../lib/workspaceServers'
import { useActiveWorkspaceId } from '../../lib/workspaceScope/workspaceScope'
import { Button } from '../ui/button'
import { useAgentRailOpen } from '../../hooks/useAgentRailOpen/useAgentRailOpen'
import { useComposerView } from '../../hooks/useComposerView/useComposerView'
import { getProjectStartup } from '../../lib/projectStartup/projectStartup'
import { NEW_FEATURE_EVENT } from '../../lib/newFeatureEvent'
import { requestOpenNotification } from '../../lib/openNotificationEvent'
import { usePendingConversation } from '../../hooks/usePendingConversation/usePendingConversation'
import { NotificationPopover } from '../NotificationPopover/NotificationPopover'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'

function BreadcrumbMenu(props: {
  label: string
  leading?: ReactNode
  href?: string
  current?: boolean
  onOpen?: () => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const openedByHover = useRef(false)
  const lastPointerType = useRef<string | undefined>(undefined)
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = undefined
  }
  const scheduleClose = () => {
    cancelClose()
    closeTimer.current = setTimeout(() => setOpen(false), 180)
  }
  useEffect(() => () => cancelClose(), [])
  useEffect(() => {
    if (open) props.onOpen?.()
  }, [open, props.onOpen])
  const navigate = () => {
    if (!props.href) return
    setOpen(false)
    window.location.assign(props.href)
  }
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <a
          href={props.href}
          role={props.href ? undefined : 'button'}
          tabIndex={0}
          aria-current={props.current ? 'page' : undefined}
          className={cn(
            'inline-flex max-w-full items-center rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[state=open]:text-foreground',
            props.current && 'text-foreground',
          )}
          onPointerEnter={(event) => {
            if (event.pointerType !== 'mouse') return
            cancelClose()
            openedByHover.current = true
            setOpen(true)
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') scheduleClose()
          }}
          onPointerDown={(event) => {
            lastPointerType.current = event.pointerType
            // A mouse click navigates; the menu opens on hover. Touch has no
            // hover, so its tap still opens the menu.
            if (event.pointerType === 'mouse') event.preventDefault()
          }}
          onClick={() => {
            // Touch taps already opened the menu; a mouse click navigates.
            if (lastPointerType.current === 'touch') return
            if (props.href) navigate()
            else if (lastPointerType.current === 'mouse') setOpen(false)
          }}
          onKeyDown={(event) => {
            if (!props.href) return
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            navigate()
          }}
        >
          <span className='inline-flex min-w-0 items-center gap-1.5 leading-4'>
            {props.leading}
            <span className='truncate'>{props.label}</span>
          </span>
        </a>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='start'
        className='max-h-80 overflow-y-auto [app-region:no-drag]'
        onPointerEnter={cancelClose}
        onPointerLeave={scheduleClose}
        onCloseAutoFocus={(event) => {
          if (openedByHover.current) event.preventDefault()
        }}
      >
        {props.children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function DesktopTitleBar() {
  const [pinned, setPinned] = useState(false)
  const [pending, setPending] = useState(false)
  const [showProjectLogos, setShowProjectLogos] = useState(false)
  const [projectError, setProjectError] = useState('')
  const [workspaceError, setWorkspaceError] = useState('')
  const togglePinRef = useRef<() => Promise<void>>(async () => undefined)
  const { route } = useHashRoute()
  const outsideProject = route.name === 'projects' || route.name === 'app-settings'
  const activeWorkspaceId = useActiveWorkspaceId()
  const agentsRail = useAgentRailOpen()
  const toggleAgentsRef = useRef(agentsRail.toggle)
  toggleAgentsRef.current = agentsRail.toggle
  const composerView = useComposerView()
  usePendingConversation()
  useEffect(() => {
    // The host hands over notifications opened from the bell or from macOS,
    // including one whose project was still loading.
    const bridge = window.agentCenterDesktop
    void bridge
      ?.takePendingNotification?.()
      .then((notification) => {
        if (notification) requestOpenNotification(notification)
      })
      .catch(() => undefined)
    return bridge?.onNotificationOpen?.(requestOpenNotification)
  }, [])
  useEffect(() => {
    return window.agentCenterDesktop?.onTitleBarMenuAction?.((action) => {
      if (action === 'toggle-pin') void togglePinRef.current()
      if (action === 'toggle-agents') toggleAgentsRef.current()
      if (action === 'toggle-composer-view') composerView.toggle()
      if (action === 'open-app-settings')
        window.location.hash = withAgentCenterParams('#/settings/ai-providers')
    })
  }, [])
  const { data, error: loadError } = useWorkspaces()
  const { data: projects, error: projectsError } = useSWR(
    'desktop:projects',
    async () => (await window.agentCenterDesktop?.listProjects()) ?? { projects: [] },
  )
  const startup = getProjectStartup()
  const projectName = data?.name ?? startup?.projectName
  const currentPath =
    data?.workspaces.find((workspace) => workspace.main)?.path ?? startup?.projectPath
  const { data: logos } = useSWR(showProjectLogos ? 'desktop:project-logos' : null, () =>
    window.agentCenterDesktop?.listProjects({ logos: true }),
  )
  const { data: logo } = useSWR(
    !outsideProject && data ? 'desktop:project-logo' : null,
    () => window.agentCenterDesktop?.projectLogo?.(),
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

  const items: BreadcrumbItem[] = [
    { label: 'Agent Center', href: withAgentCenterParams('#/projects') },
  ]
  if (!outsideProject && projectName) {
    items.push({
      label: projectName,
      content: (
        <BreadcrumbMenu
          label={projectName}
          onOpen={() => setShowProjectLogos(true)}
          href={route.name !== 'home' ? withAgentCenterParams('#/') : undefined}
          current={route.name === 'home'}
          leading={
            projectFavicon ? (
              <img
                src={projectFavicon}
                alt=''
                aria-hidden='true'
                className='size-4 shrink-0 rounded-sm object-contain'
              />
            ) : undefined
          }
        >
          {otherProjects.map((project) => (
            <DropdownMenuItem
              key={project.path}
              disabled={!project.available}
              onSelect={() => {
                setProjectError('')
                void window.agentCenterDesktop
                  ?.openProject(project.path)
                  .catch((error: unknown) => {
                    setProjectError(
                      error instanceof Error ? error.message : String(error),
                    )
                  })
              }}
            >
              {project.favicon ? (
                <img
                  src={project.favicon}
                  alt=''
                  aria-hidden='true'
                  className='size-4 shrink-0 rounded-sm object-contain'
                />
              ) : null}
              <span className='truncate'>{project.name}</span>
              {!project.available ? (
                <span className='ml-auto text-xs text-muted-foreground'>Unavailable</span>
              ) : null}
            </DropdownMenuItem>
          ))}
          {projectsError ? (
            <DropdownMenuItem disabled>Could not load projects</DropdownMenuItem>
          ) : !projects ? (
            <DropdownMenuItem disabled>Loading projects…</DropdownMenuItem>
          ) : otherProjects.length === 0 ? (
            <DropdownMenuItem disabled>No other projects</DropdownMenuItem>
          ) : null}
        </BreadcrumbMenu>
      ),
    })
  }
  // The project home, features, and project settings all live in the workspace.
  if (
    route.name === 'home' ||
    route.name === 'workspace' ||
    route.name === 'feature' ||
    route.name === 'feature-history' ||
    route.name === 'agent-settings'
  )
    items.push({
      label: workspaceName,
      content: (
        <BreadcrumbMenu label={workspaceName} current>
          {loadError ? (
            <DropdownMenuItem disabled>Could not load workspaces</DropdownMenuItem>
          ) : !data ? (
            <DropdownMenuItem disabled>Loading workspaces…</DropdownMenuItem>
          ) : (
            data.workspaces.map((workspace) => {
              const active = workspace.id === activeWorkspace?.id
              return (
                <DropdownMenuItem
                  key={workspace.id}
                  onSelect={() => chooseWorkspace(workspace)}
                  className='gap-3'
                >
                  <CheckIcon
                    aria-hidden='true'
                    className={cn(
                      'size-3.5 shrink-0',
                      active ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                  <span className='min-w-0 truncate'>{workspace.name}</span>
                </DropdownMenuItem>
              )
            })
          )}
        </BreadcrumbMenu>
      ),
    })
  if (route.name === 'feature-history') items.push({ label: 'History' })
  if (route.name === 'agent-types') {
    items.push({ label: 'Agent Types' })
    if (route.typeId) items.push({ label: route.typeId })
  }
  if (route.name === 'app-settings') items.push({ label: 'Settings' })

  useEffect(() => {
    void window.agentCenterDesktop
      ?.isAlwaysOnTop()
      .then(setPinned)
      .catch(() => undefined)
  }, [])

  const toggle = async (): Promise<void> => {
    if (!window.agentCenterDesktop || pending) return
    setPending(true)
    try {
      setPinned(await window.agentCenterDesktop.toggleAlwaysOnTop())
    } finally {
      setPending(false)
    }
  }
  togglePinRef.current = toggle

  return (
    // macOS places the traffic lights 14px from the window edge and they span
    // about 58px, so 86px gives the breadcrumbs the same 14px gap after green.
    <header className='flex h-8 shrink-0 items-center gap-2 border-b border-border bg-muted pl-[5.375rem] pr-2 [app-region:drag]'>
      <Breadcrumbs
        items={items}
        className='min-w-0 overflow-hidden [app-region:no-drag]'
      />
      <BuildBadge />
      {projectError || workspaceError ? (
        <span
          role='alert'
          className='truncate text-xs text-destructive [app-region:no-drag]'
        >
          {projectError || workspaceError}
        </span>
      ) : null}
      <div className='ml-auto flex min-w-0 items-center gap-2'>
        {outsideProject ? null : <HostUpdateControls />}
        {outsideProject ? null : <ProviderUsageStatus />}
        {/* Promote / Update concern the app, not a project, so they show everywhere. */}
        <HostUpdateButton />
        {outsideProject ? null : (
          <Button
            type='button'
            variant='titlebar'
            size='xs'
            className='[app-region:no-drag]'
            title='New feature (⇧⌘N)'
            onClick={() => window.dispatchEvent(new Event(NEW_FEATURE_EVENT))}
          >
            <PlusIcon data-icon='inline-start' />
            New feature
          </Button>
        )}
        <NotificationPopover
          scope={{ kind: 'global' }}
          source='desktop'
          onOpen={(notification) =>
            void window.agentCenterDesktop?.openNotification?.(notification)
          }
          placement='titlebar'
        />
        {composerView.enabled ? (
          <Button
            type='button'
            variant='titlebar'
            size='icon-xs'
            className='[app-region:no-drag]'
            aria-label='Exit Composer View'
            aria-pressed
            title='Exit Composer View'
            onClick={composerView.toggle}
          >
            <MessageSquareIcon className='size-3.5' />
          </Button>
        ) : null}
        {pinned ? (
          <Button
            type='button'
            variant='titlebar'
            size='icon-xs'
            className='[app-region:no-drag]'
            aria-label='Unpin from Top'
            aria-pressed
            title='Unpin from Top'
            disabled={pending}
            onClick={() => void toggle().catch(() => undefined)}
          >
            <PinStateIcon pinned />
          </Button>
        ) : null}
        <Button
          type='button'
          variant='titlebar'
          size='icon-xs'
          className='[app-region:no-drag]'
          aria-label='More actions'
          title='More actions'
          onClick={() =>
            window.agentCenterDesktop?.showTitleBarMenu?.({
              pinned,
              composerView: composerView.enabled,
              // The agents sidebar toggle lives in this menu; pages outside a
              // project have no sidebar.
              ...(outsideProject ? {} : { agentsOpen: agentsRail.open }),
            })
          }
        >
          <EllipsisIcon className='size-4' />
        </Button>
      </div>
    </header>
  )
}
