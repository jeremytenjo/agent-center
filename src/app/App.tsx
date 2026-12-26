import { SectionErrorBoundary } from '../components/ui/SectionErrorBoundary/SectionErrorBoundary'
import { useAppNavigation } from './useAppNavigation/useAppNavigation'
import { isGlobalRoute } from './routing/useHashRoute/useHashRoute'
import { GlobalRouteView } from './GlobalRouteView/GlobalRouteView'
import { lazy, Suspense, useState, type ComponentProps } from 'react'
import { AgentSidebar } from '../pages/AgentCenterPage/AgentSidebar/AgentSidebar'
import { NewFeatureDialog } from '../components/plan/NewFeatureDialog/NewFeatureDialog'
import { AppShell } from './shells/AppShell/AppShell'
import { ProjectShell } from './shells/ProjectShell/ProjectShell'
import { ProjectSettingsHeader } from './shells/ProjectSettingsHeader/ProjectSettingsHeader'
import { desktopBridge } from '../utils/host/host/host'
import {
  openGlobalBrowser,
  openWorkspaceBrowser,
} from '../modules/workspace/lib/workspaceBrowser/workspaceBrowser'
import { phoneProjectSection } from './shells/PhoneLayout/PhoneProjectShell'
import { PhoneProjectPanel } from './shells/PhoneProjectPanel/PhoneProjectPanel'
// The desktop workspace (dock layout, previews, source control) and HQ's
// editor and charts load on demand, so a phone opening its conversation list
// never downloads them. The desktop app starts the workspace with the app.
const loadWorkspacePage = () => import('../pages/WorkspacePage/WorkspacePage')
if (desktopBridge()) void loadWorkspacePage()
const WorkspacePage = lazy(() =>
  loadWorkspacePage().then((module) => ({ default: module.WorkspacePage })),
)
const PreviewWorkspace = lazy(() =>
  import('../modules/workspace/ui/PreviewWorkspace/PreviewWorkspace').then((module) => ({
    default: module.PreviewWorkspace,
  })),
)
// The command bar searches posts and pages, which reach into Content Studio;
// it loads the first time it opens.
const loadCommandBar = () => import('./shells/CommandBar/CommandBar')
if (desktopBridge()) void loadCommandBar()
const LazyCommandBar = lazy(() =>
  loadCommandBar().then((module) => ({ default: module.CommandBar })),
)
function CommandBar(props: ComponentProps<typeof LazyCommandBar>) {
  const [opened, setOpened] = useState(props.open)
  if (props.open && !opened) setOpened(true)
  return opened ? (
    <Suspense fallback={null}>
      <SectionErrorBoundary label='Command bar' resetKey={props.open}>
        <LazyCommandBar {...props} />
      </SectionErrorBoundary>
    </Suspense>
  ) : null
}
const HqPanel = lazy(() =>
  import('../modules/hq/ui/HqPanel/HqPanel').then((module) => ({
    default: module.HqPanel,
  })),
)

const AgentSettingsPage = lazy(() =>
  import('../pages/AgentSettingsPage/AgentSettingsPage').then((module) => ({
    default: module.AgentSettingsPage,
  })),
)
const AgentTypeDetailPage = lazy(() =>
  import('../pages/AgentTypeDetailPage/AgentTypeDetailPage').then((module) => ({
    default: module.AgentTypeDetailPage,
  })),
)
const AgentTypesPage = lazy(() =>
  import('../pages/AgentTypesPage/AgentTypesPage').then((module) => ({
    default: module.AgentTypesPage,
  })),
)
const FeatureDetailPage = lazy(() =>
  import('../pages/FeatureDetailPage/FeatureDetailPage').then((module) => ({
    default: module.FeatureDetailPage,
  })),
)
const FeatureHistoryPage = lazy(() =>
  import('../pages/FeatureHistoryPage/FeatureHistoryPage').then((module) => ({
    default: module.FeatureHistoryPage,
  })),
)
const FeaturesListPage = lazy(() =>
  import('../pages/FeaturesListPage/FeaturesListPage').then((module) => ({
    default: module.FeaturesListPage,
  })),
)

export function App() {
  const {
    project,
    commandBarOpen,
    setCommandBarOpen,
    toggleAgents,
    focusWorkspaceTab,
    createAgentConversation,
    redirecting,
  } = useAppNavigation()
  const {
    route,
    navigate,
    createFeatureOpen,
    setCreateFeatureOpen,
    refreshKey,
    refresh,
    mainAppUrl,
    openCreatedFeature,
    goHome,
  } = project
  if (redirecting) return null
  if (isGlobalRoute(route)) {
    return (
      <GlobalRouteView route={route} navigate={navigate}>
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
          openBrowser={openGlobalBrowser}
        />
      </GlobalRouteView>
    )
  }
  const newFeatureDialog = (
    <SectionErrorBoundary label='New feature' resetKey={createFeatureOpen}>
      <NewFeatureDialog
        open={createFeatureOpen}
        onOpenChange={setCreateFeatureOpen}
        onCreated={openCreatedFeature}
      />
    </SectionErrorBoundary>
  )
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
        <SectionErrorBoundary label='Workspace' resetKey={route}>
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
        </SectionErrorBoundary>
        {newFeatureDialog}
        <CommandBar
          open={commandBarOpen}
          onOpenChange={setCommandBarOpen}
          onFocusTab={focusWorkspaceTab}
          onToggleAgents={toggleAgents}
          onNewFeature={() => setCreateFeatureOpen(true)}
          onCreateAgent={createAgentConversation}
          onProjectHome={goHome}
          onRefresh={refresh}
          openBrowser={openWorkspaceBrowser}
        />
      </ProjectShell>
    )
  }

  // Desktop shows features in the workspace; wait for the redirect rather than
  // flashing the standalone page.
  if (route.name === 'features' && desktopBridge()) return null

  return (
    <ProjectRouteView project={project} newFeatureDialog={newFeatureDialog}>
      <CommandBar
        open={commandBarOpen}
        onOpenChange={setCommandBarOpen}
        onFocusTab={focusWorkspaceTab}
        onToggleAgents={toggleAgents}
        onNewFeature={() => setCreateFeatureOpen(true)}
        onCreateAgent={createAgentConversation}
        onProjectHome={goHome}
        onRefresh={refresh}
        openBrowser={openWorkspaceBrowser}
      />
    </ProjectRouteView>
  )
}
function ProjectRouteView({
  project,
  newFeatureDialog,
  children,
}: {
  project: ReturnType<typeof useAppNavigation>['project']
  newFeatureDialog: React.ReactNode
  children: React.ReactNode
}) {
  const {
    route,
    navigate,
    phone,
    previewOpen,
    setPreviewOpen,
    refreshKey,
    agentsOpen,
    setAgentsOpen,
    setCreateFeatureOpen,
    mainAppUrl,
    refresh,
    goHome,
  } = project
  if (isGlobalRoute(route)) return null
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
          <SectionErrorBoundary label='Agents'>
            <AgentSidebar
              docked={phone}
              onCreateFeature={() => setCreateFeatureOpen(true)}
            />
          </SectionErrorBoundary>
        ) : null
      }
      {...(phone ? { phone: { section: phoneProjectSection(route) } } : {})}
    >
      {newFeatureDialog}
      <WorkspacePreview
        phone={phone}
        previewOpen={previewOpen}
        previewRequest={project.previewRequest}
        previewTarget={project.previewTarget}
        route={route}
      />
      <div
        hidden={previewOpen || route.name === 'workspace' || route.name === 'home'}
        className={phone ? 'flex min-h-0 flex-1 flex-col' : undefined}
      >
        <SectionErrorBoundary label='Project page' resetKey={route}>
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
        </SectionErrorBoundary>
      </div>
      {children}
    </AppShell>
  )
}

function WorkspacePreview({
  phone,
  previewOpen,
  previewRequest,
  previewTarget,
  route,
}: Pick<
  ReturnType<typeof useAppNavigation>['project'],
  'phone' | 'previewOpen' | 'previewRequest' | 'previewTarget' | 'route'
>) {
  return (
    <div hidden={!previewOpen && route.name !== 'workspace' && route.name !== 'home'}>
      {/* Phones never show the preview dock; desktop browsers keep it mounted. */}
      {!phone || previewOpen ? (
        <Suspense fallback={null}>
          <SectionErrorBoundary label='Preview' resetKey={previewRequest}>
            <PreviewWorkspace target={previewTarget} request={previewRequest} />
          </SectionErrorBoundary>
        </Suspense>
      ) : null}
    </div>
  )
}
