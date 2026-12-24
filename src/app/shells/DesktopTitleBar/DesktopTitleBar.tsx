import { useRef, useState } from 'react'
import { ProviderUsageStatus } from '../../../modules/providers/ui/ProviderUsageStatus/ProviderUsageStatus'
import { HostUpdateControls } from '../../../modules/hostUpdate/ui/HostUpdateControls/HostUpdateControls'
import { HostUpdateButton } from '../../../modules/hostUpdate/ui/HostUpdateButton/HostUpdateButton'
import { BuildBadge } from '../../../modules/hostUpdate/ui/BuildBadge/BuildBadge'
import { useHashRoute } from '../../routing/useHashRoute/useHashRoute'
import { Breadcrumbs } from '../../../components/ui/Breadcrumbs/Breadcrumbs'
import { useAgentRailOpen } from '../../../modules/conversations/lib/useAgentRailOpen/useAgentRailOpen'
import { usePendingConversation } from '../../../modules/conversations/lib/usePendingConversation/usePendingConversation'
import { usePendingPersonalAssistant } from '../../../modules/conversations/lib/usePendingPersonalAssistant/usePendingPersonalAssistant'
import { useComposerView } from '../../../utils/host/useComposerView/useComposerView'
import { NotificationPopover } from '../NotificationPopover/NotificationPopover'
import type { TitleBarMenuState } from '../../../utils/host/titleBarMenuActions/titleBarMenuActions'
import { desktopBridge } from '../../../utils/host/host/host'
import {
  BreadcrumbMenu,
  CompactProjectMenu,
  ExitComposerViewButton,
  MoreActionsButton,
  NewFeatureButton,
  ProjectCrumb,
  ProjectDialogs,
  ProjectOptions,
  UnpinButton,
  WorkspaceOptions,
} from './TitleBarParts/TitleBarParts'
import {
  usePinnedWindow,
  useTitleBarHostEvents,
  useTitleBarMenuSync,
} from './useTitleBarHost/useTitleBarHost'
import { useTitleBarProjects } from './useTitleBarProjects/useTitleBarProjects'
import { titleBarBreadcrumbs } from './utils/titleBarBreadcrumbs/titleBarBreadcrumbs'

export function DesktopTitleBar() {
  const [panelTabsOpen, setPanelTabsOpen] = useState(false)
  const [phoneQrOpen, setPhoneQrOpen] = useState(false)
  const togglePinRef = useRef<() => Promise<void>>(async () => undefined)
  const { route } = useHashRoute()
  const outsideProject =
    route.name === 'projects' ||
    route.name === 'personal-assistant' ||
    route.name === 'email' ||
    route.name === 'browser' ||
    route.name === 'app-settings'
  const agentsRail = useAgentRailOpen()
  const toggleAgentsRef = useRef(agentsRail.toggle)
  toggleAgentsRef.current = agentsRail.toggle
  const composerView = useComposerView()
  usePendingConversation()
  usePendingPersonalAssistant()
  useTitleBarHostEvents({
    togglePinRef,
    toggleAgentsRef,
    toggleComposerView: composerView.toggle,
    setPanelTabsOpen,
    setPhoneQrOpen,
  })
  const projects = useTitleBarProjects({ outsideProject })
  const { projectName, projectFavicon, workspaceName, currentPath } = projects

  const projectOptions = (
    <ProjectOptions
      otherProjects={projects.otherProjects}
      loaded={Boolean(projects.projects)}
      failed={Boolean(projects.projectsError)}
      onError={projects.setProjectError}
    />
  )
  const workspaceOptions = (
    <WorkspaceOptions
      workspaces={projects.data?.workspaces}
      failed={Boolean(projects.loadError)}
      activeId={projects.activeWorkspace?.id}
      onChoose={projects.chooseWorkspace}
    />
  )
  const items = titleBarBreadcrumbs({
    route,
    outsideProject,
    projectName,
    projectCrumb: projectName ? (
      <ProjectCrumb
        projectName={projectName}
        favicon={projectFavicon}
        home={route.name === 'home'}
      >
        {projectOptions}
      </ProjectCrumb>
    ) : null,
    workspaceName,
    workspaceCrumb: (
      <BreadcrumbMenu label={workspaceName} current>
        {workspaceOptions}
      </BreadcrumbMenu>
    ),
  })

  const { pinned, pending, toggle } = usePinnedWindow()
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
  useTitleBarMenuSync({ state: titleBarMenuState })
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
          <CompactProjectMenu
            agentCenterHref={items[0].href}
            projectName={projectName}
            workspaceName={workspaceName}
            projectFavicon={projectFavicon}
            workspaceOptions={workspaceOptions}
            projectOptions={projectOptions}
          />
        )}
      </nav>
      <BuildBadge />
      {projects.projectError || projects.workspaceError ? (
        <span
          role='alert'
          className='truncate text-xs text-destructive [app-region:no-drag]'
        >
          {projects.projectError || projects.workspaceError}
        </span>
      ) : null}
      <div className='relative ml-auto flex shrink-0 items-center min-[400px]:gap-1 lg:gap-2'>
        {outsideProject ? null : <HostUpdateControls />}
        {outsideProject ? null : <ProviderUsageStatus />}
        {/* Promote / Update concern the app, not a project, so they show everywhere. */}
        <HostUpdateButton />
        {outsideProject ? null : <NewFeatureButton />}
        <NotificationPopover
          scope={{ kind: 'global' }}
          source='desktop'
          onOpen={(notification) =>
            void desktopBridge()?.openNotification?.(notification)
          }
          placement='titlebar'
        />
        {composerView.enabled ? (
          <ExitComposerViewButton onClick={composerView.toggle} />
        ) : null}
        {pinned ? (
          <UnpinButton
            disabled={pending}
            onClick={() => void toggle().catch(() => undefined)}
          />
        ) : null}
        <MoreActionsButton state={titleBarMenuState} />
        {outsideProject ? null : (
          <ProjectDialogs
            panelTabsOpen={panelTabsOpen}
            setPanelTabsOpen={setPanelTabsOpen}
            phoneQrOpen={phoneQrOpen}
            setPhoneQrOpen={setPhoneQrOpen}
            projectName={projectName}
            projectPath={currentPath}
          />
        )}
      </div>
    </header>
  )
}
