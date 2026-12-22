import type { PreviewTarget } from '@agent-center/modules/workspace/ui/PreviewWorkspace/PreviewWorkspace'
import { lazy, Suspense, useEffect, useState, type ComponentProps } from 'react'

import { AgentSidebar } from '@agent-center/pages/AgentCenterPage/AgentSidebar/AgentSidebar'
import type { WorkspaceTabPanelId } from '@agent-center/app/shells/CommandBar/CommandBar'
import { NewFeatureDialog } from '@agent-center/components/plan/NewFeatureDialog/NewFeatureDialog'
import { AppShell } from '@agent-center/app/shells/AppShell/AppShell'
import { GlobalShell } from '@agent-center/app/shells/GlobalShell/GlobalShell'
import { ProjectShell } from '@agent-center/app/shells/ProjectShell/ProjectShell'
import { ProjectSettingsHeader } from '@agent-center/app/shells/ProjectSettingsHeader/ProjectSettingsHeader'
import { useGlobalShortcuts } from '@agent-center/utils/navigation/useGlobalShortcuts/useGlobalShortcuts'
import { useHashRoute } from '@agent-center/app/routing/useHashRoute/useHashRoute'
import {
  withAgentCenterParams,
  writeAgentCenterParams,
  writeAgentConversationParam,
  writeStoredAgentConversation,
} from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import {
  openAgentRail,
  toggleAgentRail,
} from '@agent-center/modules/conversations/lib/useAgentRailOpen/useAgentRailOpen'
import { requestComposerFocus } from '@agent-center/modules/conversations/lib/composerFocus/composerFocus'
import { resolveMainAppUrl } from '@agent-center/utils/navigation/mainAppUrl/mainAppUrl'
import { NEW_FEATURE_EVENT } from '@agent-center/utils/features/newFeatureEvent/newFeatureEvent'
import { apiPost } from '@agent-center/utils/api/api/api'
import { emailPageHash } from '@agent-center/pages/EmailPage/emailPageHash/emailPageHash'
import { desktopBridge } from '@agent-center/utils/host/host/host'
import { gatewayRedirect } from '@agent-center/utils/host/host/gatewayScope'
import {
  useHostCapabilities,
  useHostCapability,
} from '@agent-center/utils/host/host/hostCapabilities'
import { usePhoneLayout } from '@agent-center/utils/host/host/usePhoneLayout'
import { phoneProjectSection } from '@agent-center/app/shells/PhoneLayout/PhoneProjectShell'
import { PhoneProjectPanel } from '@agent-center/app/shells/PhoneProjectPanel/PhoneProjectPanel'

// The desktop workspace (dock layout, previews, source control) and HQ's
// editor and charts load on demand, so a phone opening its conversation list
// never downloads them. The desktop app starts the workspace with the app.
const loadWorkspacePage = () => import('@agent-center/pages/WorkspacePage/WorkspacePage')
if (desktopBridge()) void loadWorkspacePage()
const WorkspacePage = lazy(() =>
  loadWorkspacePage().then((module) => ({ default: module.WorkspacePage })),
)
const PreviewWorkspace = lazy(() =>
  import('@agent-center/modules/workspace/ui/PreviewWorkspace/PreviewWorkspace').then(
    (module) => ({
      default: module.PreviewWorkspace,
    }),
  ),
)
// The command bar searches posts and pages, which reach into Content Studio;
// it loads the first time it opens.
const loadCommandBar = () => import('@agent-center/app/shells/CommandBar/CommandBar')
if (desktopBridge()) void loadCommandBar()
const LazyCommandBar = lazy(() =>
  loadCommandBar().then((module) => ({ default: module.CommandBar })),
)
function CommandBar(props: ComponentProps<typeof LazyCommandBar>) {
  const [opened, setOpened] = useState(props.open)
  if (props.open && !opened) setOpened(true)
  return opened ? (
    <Suspense fallback={null}>
      <LazyCommandBar {...props} />
    </Suspense>
  ) : null
}
const HqPanel = lazy(() =>
  import('@agent-center/modules/hq/ui').then((module) => ({ default: module.HqPanel })),
)

const ProjectsPage = lazy(() =>
  import('@agent-center/pages/ProjectsPage/ProjectsPage').then((module) => ({
    default: module.ProjectsPage,
  })),
)
const PersonalAssistantPage = lazy(() =>
  import('@agent-center/pages/PersonalAssistantPage/PersonalAssistantPage').then(
    (module) => ({
      default: module.PersonalAssistantPage,
    }),
  ),
)
const EmailPage = lazy(() =>
  import('@agent-center/pages/EmailPage/EmailPage').then((module) => ({
    default: module.EmailPage,
  })),
)
const GlobalBrowserPage = lazy(() =>
  import('@agent-center/pages/GlobalBrowserPage/GlobalBrowserPage').then((module) => ({
    default: module.GlobalBrowserPage,
  })),
)
const AppSettingsPage = lazy(() =>
  import('@agent-center/pages/AppSettingsPage/AppSettingsPage').then((module) => ({
    default: module.AppSettingsPage,
  })),
)
const AgentSettingsPage = lazy(() =>
  import('@agent-center/pages/AgentSettingsPage/AgentSettingsPage').then((module) => ({
    default: module.AgentSettingsPage,
  })),
)
const AgentTypeDetailPage = lazy(() =>
  import('@agent-center/pages/AgentTypeDetailPage/AgentTypeDetailPage').then(
    (module) => ({
      default: module.AgentTypeDetailPage,
    }),
  ),
)
const AgentTypesPage = lazy(() =>
  import('@agent-center/pages/AgentTypesPage/AgentTypesPage').then((module) => ({
    default: module.AgentTypesPage,
  })),
)
const FeatureDetailPage = lazy(() =>
  import('@agent-center/pages/FeatureDetailPage/FeatureDetailPage').then((module) => ({
    default: module.FeatureDetailPage,
  })),
)
const FeatureHistoryPage = lazy(() =>
  import('@agent-center/pages/FeatureHistoryPage/FeatureHistoryPage').then((module) => ({
    default: module.FeatureHistoryPage,
  })),
)
const FeaturesListPage = lazy(() =>
  import('@agent-center/pages/FeaturesListPage/FeaturesListPage').then((module) => ({
    default: module.FeaturesListPage,
  })),
)

export function App() {
  const { route, navigate } = useHashRoute()
  const phone = usePhoneLayout()
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null)
  const [previewRequest, setPreviewRequest] = useState(0)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [agentsOpen, setAgentsOpen] = useState(true)
  const [createFeatureOpen, setCreateFeatureOpen] = useState(false)
  const [commandBarOpen, setCommandBarOpen] = useState(false)
  const mainAppUrl = resolveMainAppUrl({ configured: import.meta.env.VITE_APP_URL }).url
  const globalRoute =
    route.name === 'projects' ||
    route.name === 'email' ||
    route.name === 'browser' ||
    route.name === 'personal-assistant' ||
    route.name === 'app-settings'
  // Behind the phone gateway each page talks to one server, so a route that
  // belongs to the other one moves there.
  const gatewayMove = gatewayRedirect({ global: globalRoute, hash: window.location.hash })
  useEffect(() => {
    if (gatewayMove) window.location.replace(gatewayMove)
  }, [gatewayMove])
  // Without a feature's plan (behind the phone gateway) a feature opens its
  // agents in the chat, where its task progress shows.
  const featureDetail = useHostCapability('features.detail')
  const capabilitiesKnown = useHostCapabilities() !== undefined
  const featureFallback =
    capabilitiesKnown && !featureDetail && route.name === 'feature'
      ? `#/?agentFeature=${encodeURIComponent(route.featureId)}`
      : null
  useEffect(() => {
    if (featureFallback) window.location.replace(featureFallback)
  }, [featureFallback])
  useEffect(() => {
    if (route.name !== 'agent-settings') return
    const settingsHash = withAgentCenterParams(`#/agent-center/settings/${route.tab}`)
    if (window.location.hash !== settingsHash)
      window.history.replaceState(null, '', settingsHash)
  }, [route])

  useEffect(() => {
    setPreviewOpen(false)
  }, [route])

  useEffect(() => {
    const open = (): void => setCreateFeatureOpen(true)
    window.addEventListener(NEW_FEATURE_EVENT, open)
    return () => window.removeEventListener(NEW_FEATURE_EVENT, open)
  }, [])

  // The project page owns the features list in the desktop app. Keep old
  // agent-center links working by sending them to that page.
  useEffect(() => {
    if (desktopBridge() && route.name === 'features') navigate({ to: '#/' })
  }, [navigate, route.name])

  useEffect(() => {
    const open = (event: Event): void => {
      setPreviewTarget((event as CustomEvent<PreviewTarget>).detail)
      setPreviewRequest((value) => value + 1)
      setPreviewOpen(true)
    }
    window.addEventListener('agent-center:open-preview', open)
    return () => window.removeEventListener('agent-center:open-preview', open)
  }, [])

  const refresh = (): void => setRefreshKey((value) => value + 1)
  const goHome = (): void => {
    setPreviewOpen(false)
    navigate({ to: '#/' })
  }
  const toggleAgents = (): void => {
    setAgentsOpen((open) => !open)
    toggleAgentRail()
  }
  const focusWorkspaceTab = (panelId: WorkspaceTabPanelId): void => {
    setPreviewOpen(false)
    if (panelId === 'content-studio' && !desktopBridge()) {
      navigate({ to: '#/workspace?studio=active' })
      return
    }
    if (
      route.name === 'projects' ||
      route.name === 'email' ||
      route.name === 'browser' ||
      route.name === 'personal-assistant' ||
      route.name === 'app-settings'
    ) {
      navigate({ to: '#/workspace' })
      requestAnimationFrame(() => {
        window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: panelId }))
      })
      return
    }
    window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: panelId }))
  }
  useGlobalShortcuts({
    'command-bar': () => setCommandBarOpen((open) => !open),
    'focus-tab-browser': () => focusWorkspaceTab('main'),
    'focus-tab-terminal': () => focusWorkspaceTab('terminal'),
    'focus-tab-files': () => focusWorkspaceTab('files'),
    'focus-tab-source-code': () => focusWorkspaceTab('source-code'),
    'focus-tab-npm-scripts': () => focusWorkspaceTab('npm-scripts'),
    'focus-tab-settings': () => focusWorkspaceTab('settings'),
    'focus-tab-handoffs': () => focusWorkspaceTab('handoffs'),
    'toggle-agents': toggleAgents,
    'new-feature': () => setCreateFeatureOpen(true),
    'open-workspace': () => {
      if (!desktopBridge()) return
      setPreviewOpen(false)
      navigate({ to: '#/workspace' })
    },
    'project-home': goHome,
    'open-settings': () => {
      setPreviewOpen(false)
      navigate({ to: '#/agent-center/settings/general' })
    },
    refresh,
  })

  const openCreatedFeature = (featureId: string): void => {
    refresh()
    navigate({ to: `#/features/${encodeURIComponent(featureId)}/summary` })
    writeAgentCenterParams({ featureId, agentId: null })
  }

  const createAgentConversation = (props: { typeId: string }): void => {
    void (async () => {
      try {
        const result = await apiPost<{ conversation: { id: string } }>({
          path: '/api/agent-conversations',
          body: { typeId: props.typeId },
        })
        const conversationId = result.conversation.id
        setAgentsOpen(true)
        openAgentRail()
        requestComposerFocus()
        writeStoredAgentConversation({ conversationId })
        writeAgentCenterParams({ featureId: null, agentId: null }, { replace: true })
        writeAgentConversationParam({ conversationId })
      } catch (error) {
        console.error('Could not create agent conversation.', error)
      }
    })()
  }

  if (gatewayMove || featureFallback || (route.name === 'feature' && !capabilitiesKnown))
    return null
  if (globalRoute) {
    const globalPage = route.name === 'app-settings' ? ('settings' as const) : route.name
    return (
      <GlobalShell
        page={globalPage}
        hideBars={route.name === 'email' && Boolean(route.threadId)}
        conversationId={
          route.name === 'personal-assistant' || route.name === 'email'
            ? route.conversationId
            : undefined
        }
        onSelectConversation={
          route.name === 'personal-assistant'
            ? (conversationId) =>
                navigate({
                  to: `#/personal-assistant?conversation=${encodeURIComponent(conversationId)}`,
                })
            : route.name === 'email'
              ? (conversationId) =>
                  navigate({
                    to: emailPageHash({
                      ...(route.accountId ? { accountId: route.accountId } : {}),
                      ...(route.threadId ? { threadId: route.threadId } : {}),
                      conversationId,
                    }),
                  })
              : undefined
        }
        onClearConversation={
          route.name === 'personal-assistant' && route.conversationId
            ? () => navigate({ to: '#/personal-assistant' })
            : route.name === 'email' && route.conversationId
              ? () =>
                  navigate({
                    to: emailPageHash({
                      ...(route.accountId ? { accountId: route.accountId } : {}),
                      ...(route.threadId ? { threadId: route.threadId } : {}),
                    }),
                  })
              : undefined
        }
      >
        {route.name === 'projects' ? (
          <ProjectsPage onCurrentProject={() => navigate({ to: '#/' })} />
        ) : route.name === 'email' ? (
          <EmailPage
            accountId={route.accountId}
            threadId={route.threadId}
            onNavigate={(to) => navigate({ to })}
          />
        ) : route.name === 'browser' ? (
          <GlobalBrowserPage />
        ) : route.name === 'personal-assistant' ? (
          <PersonalAssistantPage
            tab={route.tab}
            conversationId={route.conversationId}
            onNavigate={(to) => navigate({ to })}
          />
        ) : route.name === 'app-settings' ? (
          <AppSettingsPage
            tab={route.tab}
            {...(route.tab === 'debug' ? { section: route.section } : {})}
            {...(route.tab === 'content-studio'
              ? { contentStudioSection: route.section }
              : {})}
            {...(route.tab === 'agent-types' && route.typeId
              ? { typeId: route.typeId }
              : {})}
          />
        ) : null}
        <CommandBar
          open={commandBarOpen}
          onOpenChange={setCommandBarOpen}
          onFocusTab={focusWorkspaceTab}
          onToggleAgents={toggleAgents}
          onNewFeature={() => {
            // The new feature dialog belongs to the project pages.
            navigate({ to: '#/workspace' })
            setCreateFeatureOpen(true)
          }}
          onCreateAgent={createAgentConversation}
          onProjectHome={goHome}
          onRefresh={refresh}
        />
      </GlobalShell>
    )
  }
  // In the desktop app the project home is the workspace, and features and
  // project settings are panels in it.
  const desktopWorkspaceRoute =
    route.name === 'home' ||
    route.name === 'workspace' ||
    route.name === 'feature' ||
    route.name === 'feature-history' ||
    route.name === 'agent-settings' ||
    route.name === 'hq'
  if (
    (desktopBridge() && desktopWorkspaceRoute) ||
    (route.name === 'workspace' && route.studioScope)
  ) {
    return (
      <ProjectShell onCreateFeature={() => setCreateFeatureOpen(true)}>
        <WorkspacePage
          mainAppUrl={mainAppUrl}
          onProjects={() => navigate({ to: '#/projects' })}
          onProject={() => navigate({ to: '#/' })}
          featureRoute={
            route.name === 'feature' || route.name === 'feature-history'
              ? route
              : undefined
          }
          {...(route.name === 'agent-settings' ? { settingsTab: route.tab } : {})}
          studioScope={route.name === 'workspace' ? route.studioScope : undefined}
          refreshKey={refreshKey}
          onRefresh={refresh}
          navigate={navigate}
        />
        <NewFeatureDialog
          open={createFeatureOpen}
          onOpenChange={setCreateFeatureOpen}
          onCreated={openCreatedFeature}
        />
        <CommandBar
          open={commandBarOpen}
          onOpenChange={setCommandBarOpen}
          onFocusTab={focusWorkspaceTab}
          onToggleAgents={toggleAgents}
          onNewFeature={() => setCreateFeatureOpen(true)}
          onCreateAgent={createAgentConversation}
          onProjectHome={goHome}
          onRefresh={refresh}
        />
      </ProjectShell>
    )
  }

  // Desktop shows features in the workspace; wait for the redirect rather than
  // flashing the standalone page.
  if (route.name === 'features' && desktopBridge()) return null

  return (
    <AppShell
      onProjects={() => navigate({ to: '#/projects' })}
      onWorkspace={() => setPreviewOpen(true)}
      mainAppUrl={mainAppUrl}
      onHome={goHome}
      agentsOpen={agentsOpen}
      onAgents={() => setAgentsOpen((open) => !open)}
      onAgentSettings={() => {
        setPreviewOpen(false)
        navigate({ to: '#/agent-center/settings/general' })
      }}
      onRefresh={refresh}
      headerStart={
        route.name === 'agent-settings' ? (
          <ProjectSettingsHeader onHome={goHome} />
        ) : undefined
      }
      hideHeaderActions={route.name === 'agent-settings'}
      sidebar={
        agentsOpen || phone ? (
          <AgentSidebar
            docked={phone}
            onCreateFeature={() => setCreateFeatureOpen(true)}
          />
        ) : null
      }
      {...(phone ? { phone: { section: phoneProjectSection(route) } } : {})}
    >
      <NewFeatureDialog
        open={createFeatureOpen}
        onOpenChange={setCreateFeatureOpen}
        onCreated={openCreatedFeature}
      />
      <div hidden={!previewOpen && route.name !== 'workspace' && route.name !== 'home'}>
        {/* Phones never show the preview dock; desktop browsers keep it mounted. */}
        {!phone || previewOpen ? (
          <Suspense fallback={null}>
            <PreviewWorkspace target={previewTarget} request={previewRequest} />
          </Suspense>
        ) : null}
      </div>
      <div
        hidden={previewOpen || route.name === 'workspace' || route.name === 'home'}
        className={phone ? 'flex min-h-0 flex-1 flex-col' : undefined}
      >
        {route.name === 'home' || route.name === 'workspace' ? null : route.name ===
          'hq' ? (
          <Suspense fallback={null}>
            <HqPanel />
          </Suspense>
        ) : route.name === 'project-panel' ? (
          <PhoneProjectPanel
            panel={route.panel}
            onOpenFile={() => navigate({ to: '#/panel/files' })}
          />
        ) : route.name === 'features' ? (
          <FeaturesListPage
            refreshKey={refreshKey}
            onCreateFeature={() => setCreateFeatureOpen(true)}
            onOpenFeature={(featureId, status) =>
              navigate({
                to: `#/features/${featureId}/${status === 'review' ? 'implement' : 'summary'}`,
              })
            }
          />
        ) : route.name === 'agent-settings' ? (
          <AgentSettingsPage tab={route.tab} />
        ) : route.name === 'agent-types' ? (
          route.typeId ? (
            <AgentTypeDetailPage key={route.typeId} typeId={route.typeId} />
          ) : (
            <AgentTypesPage />
          )
        ) : route.name === 'feature-history' ? (
          <FeatureHistoryPage
            key={route.featureId}
            featureId={route.featureId}
            refreshKey={refreshKey}
            onBack={() =>
              navigate({
                to: `#/features/${route.featureId}/${route.from ?? 'summary'}`,
              })
            }
          />
        ) : (
          <FeatureDetailPage
            key={route.featureId}
            featureId={route.featureId}
            tab={route.tab}
            taskFilter={route.taskFilter}
            taskId={route.taskId}
            refreshKey={refreshKey}
            agentsOpen={agentsOpen}
            onRefresh={refresh}
            onBack={() => navigate({ to: '#/agent-center' })}
            onAgents={() => setAgentsOpen(true)}
            onRemoved={() => {
              refresh()
              navigate({ to: '#/agent-center' })
            }}
            onTabChange={(tab) =>
              navigate({ to: `#/features/${route.featureId}/${tab}` })
            }
            onHistory={(tab) =>
              navigate({ to: `#/features/${route.featureId}/history?from=${tab}` })
            }
            onOpenTasks={(query) =>
              navigate({
                to: `#/features/${route.featureId}/tasks${query ? `?${query}` : ''}`,
              })
            }
            onReviewTaskChange={(taskId) =>
              navigate({
                to: `#/features/${route.featureId}/implement?task=${encodeURIComponent(taskId)}`,
              })
            }
          />
        )}
      </div>
      <CommandBar
        open={commandBarOpen}
        onOpenChange={setCommandBarOpen}
        onFocusTab={focusWorkspaceTab}
        onToggleAgents={toggleAgents}
        onNewFeature={() => setCreateFeatureOpen(true)}
        onCreateAgent={createAgentConversation}
        onProjectHome={goHome}
        onRefresh={refresh}
      />
    </AppShell>
  )
}
