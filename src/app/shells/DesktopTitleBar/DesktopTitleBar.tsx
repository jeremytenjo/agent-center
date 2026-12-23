import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  CheckIcon,
  ChevronDownIcon,
  EllipsisIcon,
  FolderIcon,
  MessageCircleMoreIcon,
  PlusIcon,
} from 'lucide-react'
import { PinStateIcon } from '../../../components/ui/PinStateIcon'
import { ProviderUsageStatus } from '../../../modules/providers/ui/ProviderUsageStatus/ProviderUsageStatus'
import { HostUpdateControls } from '../../../modules/hostUpdate/ui/HostUpdateControls/HostUpdateControls'
import { HostUpdateButton } from '../../../modules/hostUpdate/ui/HostUpdateButton/HostUpdateButton'
import { BuildBadge } from '../../../modules/hostUpdate/ui/BuildBadge/BuildBadge'
import useSWR from 'swr'

import { useHashRoute } from '../../routing/useHashRoute/useHashRoute'
import { withAgentCenterParams } from '../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { cn } from 'cn'
import {
  Breadcrumbs,
  type BreadcrumbItem,
} from '../../../components/ui/Breadcrumbs/Breadcrumbs'
import {
  selectWorkspace,
  useWorkspaces,
  type WorkspaceSummary,
} from '../../../modules/workspace/lib/workspaceServers/workspaceServers'
import { useActiveWorkspaceId } from '../../../modules/workspace/lib/workspaceScope/workspaceScope'
import { Button } from '../../../components/ui/button'
import { useAgentRailOpen } from '../../../modules/conversations/lib/useAgentRailOpen/useAgentRailOpen'
import { usePendingConversation } from '../../../modules/conversations/lib/usePendingConversation/usePendingConversation'
import { usePendingPersonalAssistant } from '../../../modules/conversations/lib/usePendingPersonalAssistant/usePendingPersonalAssistant'
import { useComposerView } from '../../../utils/host/useComposerView/useComposerView'
import { getProjectStartup } from '../../../utils/project/projectStartup/projectStartup'
import { NEW_FEATURE_EVENT } from '../../../utils/features/newFeatureEvent/newFeatureEvent'
import { requestOpenNotification } from '../../../utils/navigation/openNotificationEvent/openNotificationEvent'
import { NotificationPopover } from '../NotificationPopover/NotificationPopover'
import { PanelTabsMenu } from './PanelTabsMenu/PanelTabsMenu'
import { PhoneProjectQrDialog } from '../../../modules/phoneAccess/ui/PhoneProjectQrDialog/PhoneProjectQrDialog'
import { openPhoneAppOnMac } from '../../../modules/phoneAccess/ui/openPhoneAppOnMac/openPhoneAppOnMac'
import type { TitleBarMenuState } from '../../../utils/host/titleBarMenuActions/titleBarMenuActions'
import {
  setTitleBarMenuState,
  subscribeTitleBarMenuAction,
} from '../../../utils/host/titleBarMenuBridge/titleBarMenuBridge'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '../../../components/ui/dropdown-menu'
import { desktopBridge } from '../../../utils/host/host/host'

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
        className='max-h-80 max-w-[calc(100vw-1rem)] overflow-y-auto [app-region:no-drag]'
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
  const [panelTabsOpen, setPanelTabsOpen] = useState(false)
  const [phoneQrOpen, setPhoneQrOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [projectError, setProjectError] = useState('')
  const [workspaceError, setWorkspaceError] = useState('')
  const togglePinRef = useRef<() => Promise<void>>(async () => undefined)
  const { route } = useHashRoute()
  const outsideProject =
    route.name === 'projects' ||
    route.name === 'personal-assistant' ||
    route.name === 'email' ||
    route.name === 'browser' ||
    route.name === 'app-settings'
  const activeWorkspaceId = useActiveWorkspaceId()
  const agentsRail = useAgentRailOpen()
  const toggleAgentsRef = useRef(agentsRail.toggle)
  toggleAgentsRef.current = agentsRail.toggle
  const composerView = useComposerView()
  usePendingConversation()
  usePendingPersonalAssistant()
  useEffect(() => {
    // The host hands over notifications opened from the bell or from macOS,
    // including one whose project was still loading.
    const bridge = desktopBridge()
    void bridge
      ?.takePendingNotification?.()
      .then((notification) => {
        if (notification) requestOpenNotification(notification)
      })
      .catch(() => undefined)
    return bridge?.onNotificationOpen?.(requestOpenNotification)
  }, [])
  useEffect(() => {
    const handleAction = (action: string): void => {
      if (action === 'toggle-pin') void togglePinRef.current()
      if (action === 'toggle-agents') toggleAgentsRef.current()
      if (action === 'toggle-composer-view') composerView.toggle()
      if (action === 'open-panel-tabs')
        window.requestAnimationFrame(() => setPanelTabsOpen(true))
      if (action === 'open-phone-qr') setPhoneQrOpen(true)
      if (action === 'open-phone-app-on-mac')
        // Phone access is off or Tailscale is down: the settings card says why.
        void openPhoneAppOnMac().catch(() => {
          window.location.hash = withAgentCenterParams('#/settings/phone-access')
        })
      if (action === 'open-app-settings')
        window.location.hash = withAgentCenterParams('#/settings/ai-providers')
      if (action === 'reload') desktopBridge()?.reloadHost?.()
    }
    const offDesktop = desktopBridge()?.onTitleBarMenuAction?.(handleAction)
    const { unsubscribe: offBridge } = subscribeTitleBarMenuAction({
      onAction: handleAction,
    })
    return () => {
      offDesktop?.()
      offBridge()
    }
  }, [])
  const { data, error: loadError } = useWorkspaces()
  const { data: projects, error: projectsError } = useSWR(
    'desktop:projects',
    async () => (await desktopBridge()?.listProjects()) ?? { projects: [] },
  )
  const startup = getProjectStartup()
  const projectName = data?.name ?? startup?.projectName
  const currentPath =
    data?.workspaces.find((workspace) => workspace.main)?.path ?? startup?.projectPath
  const { data: logo } = useSWR(
    !outsideProject && data ? 'desktop:project-logo' : null,
    () => desktopBridge()?.projectLogo?.(),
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

  const projectOptions = (
    <>
      {' '}
      {otherProjects.map((project) => (
        <DropdownMenuItem
          key={project.path}
          disabled={!project.available}
          onSelect={() => {
            setProjectError('')
            void desktopBridge()
              ?.openProject(project.path)
              .catch((error: unknown) => {
                setProjectError(error instanceof Error ? error.message : String(error))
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
    </>
  )
  const workspaceOptions = (
    <>
      {' '}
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
                className={cn('size-3.5 shrink-0', active ? 'opacity-100' : 'opacity-0')}
              />
              <span className='min-w-0 truncate'>{workspace.name}</span>
            </DropdownMenuItem>
          )
        })
      )}
    </>
  )
  const items: BreadcrumbItem[] = [
    {
      label: 'Agent Center',
      ...(route.name === 'projects' ? {} : { href: withAgentCenterParams('#/projects') }),
    },
  ]
  if (!outsideProject && projectName) {
    items.push({
      label: projectName,
      content: (
        <BreadcrumbMenu
          label={projectName}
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
          {projectOptions}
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
          {workspaceOptions}
        </BreadcrumbMenu>
      ),
    })
  if (route.name === 'feature-history') items.push({ label: 'History' })
  if (route.name === 'agent-types') {
    items.push({ label: 'Agent Types' })
    if (route.typeId) items.push({ label: route.typeId })
  }
  if (route.name === 'personal-assistant') {
    items.push({ label: 'Personal Assistant' })
  }
  if (route.name === 'email') {
    items.push({ label: 'Email' })
  }
  if (route.name === 'browser') {
    items.push({ label: 'Browser' })
  }
  if (route.name === 'app-settings') items.push({ label: 'Settings' })

  const phoneQr = Boolean(currentPath && desktopBridge()?.phoneAccessStatus)
  const phoneApp = Boolean(desktopBridge()?.pairPhone)
  const titleBarMenuState: TitleBarMenuState = {
    pinned,
    phoneApp,
    composerView: composerView.enabled,
    agentsOpen: agentsRail.open,
    ...(outsideProject
      ? {}
      : {
          panelTabs: true,
          phoneQr,
        }),
  }

  useEffect(() => {
    setTitleBarMenuState({ state: titleBarMenuState })
  }, [pinned, composerView.enabled, outsideProject, agentsRail.open, phoneQr, phoneApp])

  useEffect(() => () => setTitleBarMenuState({ state: null }), [])

  useEffect(() => {
    void desktopBridge()
      ?.isAlwaysOnTop()
      .then(setPinned)
      .catch(() => undefined)
  }, [])

  const toggle = async (): Promise<void> => {
    const bridge = desktopBridge()
    if (!bridge || pending) return
    setPending(true)
    try {
      setPinned(await bridge.toggleAlwaysOnTop())
    } finally {
      setPending(false)
    }
  }
  togglePinRef.current = toggle

  return (
    // macOS places the traffic lights 14px from the window edge and they span
    // about 58px, so 86px gives the breadcrumbs the same 14px gap after green.
    // The bottom border takes 1px of the 32px bar and the text and icons sit
    // optically high, so pt-0.5 lines their middle up with the traffic lights.
    <header className='flex h-8 shrink-0 items-center gap-1 border-b border-border bg-muted pt-0.5 pr-1 pl-[86px] [app-region:drag] sm:gap-2 sm:pr-2'>
      <Breadcrumbs
        items={items}
        className='hidden min-w-0 [app-region:no-drag] sm:block'
      />
      <nav aria-label='Breadcrumb' className='min-w-0 [app-region:no-drag] sm:hidden'>
        {outsideProject ? (
          <a href={items[0].href} className='block truncate text-xs'>
            Agent Center
          </a>
        ) : (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                variant='titlebar'
                size='xs'
                className='max-w-full gap-1 px-0 text-foreground'
                title={
                  projectName
                    ? projectName + ' · ' + workspaceName
                    : 'Projects and workspaces'
                }
                aria-label='Projects and workspaces'
              >
                {projectFavicon ? (
                  <img
                    src={projectFavicon}
                    alt=''
                    className='size-4 shrink-0 rounded-sm object-contain'
                  />
                ) : (
                  <FolderIcon className='size-4 min-[360px]:hidden' />
                )}
                <span className='hidden truncate min-[360px]:block'>
                  {projectName ?? 'Agent Center'}
                </span>
                <ChevronDownIcon className='size-3' />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align='start'
              className='max-h-[min(26rem,80vh)] w-[min(16rem,calc(100vw-1rem))] overflow-y-auto [app-region:no-drag]'
            >
              <DropdownMenuItem asChild>
                <a href={items[0].href}>Agent Center</a>
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href={withAgentCenterParams('#/')}>
                  <span className='truncate'>{projectName ?? 'Project home'}</span>
                </a>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <p className='px-2 py-1 text-xs text-muted-foreground'>Workspaces</p>
              {workspaceOptions}
              <DropdownMenuSeparator />
              <p className='px-2 py-1 text-xs text-muted-foreground'>Other projects</p>
              {projectOptions}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </nav>
      <BuildBadge />
      {projectError || workspaceError ? (
        <span
          role='alert'
          className='truncate text-xs text-destructive [app-region:no-drag]'
        >
          {projectError || workspaceError}
        </span>
      ) : null}
      <div className='relative ml-auto flex shrink-0 items-center min-[400px]:gap-1 lg:gap-2'>
        {outsideProject ? null : <HostUpdateControls />}
        {outsideProject ? null : <ProviderUsageStatus />}
        {/* Promote / Update concern the app, not a project, so they show everywhere. */}
        <HostUpdateButton />
        {outsideProject ? null : (
          <Button
            type='button'
            variant='titlebar'
            size='xs'
            className='[app-region:no-drag] max-lg:size-6 max-lg:px-0!'
            title='New feature (⇧⌘N)'
            onClick={() => window.dispatchEvent(new Event(NEW_FEATURE_EVENT))}
          >
            <PlusIcon data-icon='inline-start' />
            <span className='max-lg:sr-only'>New feature</span>
          </Button>
        )}
        <NotificationPopover
          scope={{ kind: 'global' }}
          source='desktop'
          onOpen={(notification) =>
            void desktopBridge()?.openNotification?.(notification)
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
            <MessageCircleMoreIcon className='size-3.5' />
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
          onClick={() => desktopBridge()?.showTitleBarMenu?.(titleBarMenuState)}
        >
          <EllipsisIcon className='size-4' />
        </Button>
        {outsideProject ? null : (
          <>
            <PanelTabsMenu open={panelTabsOpen} onOpenChange={setPanelTabsOpen} />
            <PhoneProjectQrDialog
              open={phoneQrOpen}
              onOpenChange={setPhoneQrOpen}
              projectName={projectName}
              projectPath={currentPath}
              onOpenSettings={() => {
                window.location.hash = withAgentCenterParams('#/settings/phone-access')
              }}
            />
          </>
        )}
      </div>
    </header>
  )
}
