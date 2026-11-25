import { ProjectsPage } from './pages/ProjectsPage/ProjectsPage'
import { ProjectHomePage } from './pages/ProjectHomePage/ProjectHomePage'
import { WorkspacePage } from './pages/WorkspacePage/WorkspacePage'
import {
  PreviewWorkspace,
  type PreviewTarget,
} from './components/PreviewWorkspace/PreviewWorkspace'
import { useEffect, useState } from 'react'

import { AgentSidebar } from './pages/AgentCenterPage/AgentCenterPage'
import { NewFeatureDialog } from './components/NewFeatureDialog/NewFeatureDialog'
import { AgentSettingsPage } from './pages/AgentSettingsPage/AgentSettingsPage'
import { AgentTypesPage } from './pages/AgentTypesPage/AgentTypesPage'
import { AppShell } from './components/AppShell/AppShell'
import { ProjectHeader } from './components/ProjectHeader/ProjectHeader'
import { ProjectShell } from './components/ProjectShell/ProjectShell'
import { ProjectSettingsHeader } from './components/ProjectSettingsHeader/ProjectSettingsHeader'
import { FeatureDetailPage } from './pages/FeatureDetailPage/FeatureDetailPage'
import { FeatureHistoryPage } from './pages/FeatureHistoryPage/FeatureHistoryPage'
import { FeaturesListPage } from './pages/FeaturesListPage/FeaturesListPage'
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts/useGlobalShortcuts'
import { useHashRoute } from './hooks/useHashRoute'
import { withAgentCenterParams, writeAgentCenterParams } from './lib/agentFeatureUrl'
import { toggleAgentRail } from './hooks/useAgentRailOpen/useAgentRailOpen'
import { resolveMainAppUrl } from './lib/mainAppUrl/mainAppUrl'

export function App() {
  const { route, navigate } = useHashRoute()
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null)
  const [previewRequest, setPreviewRequest] = useState(0)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [agentsOpen, setAgentsOpen] = useState(true)
  const [createFeatureOpen, setCreateFeatureOpen] = useState(false)
  const mainAppUrl = resolveMainAppUrl({ configured: import.meta.env.VITE_APP_URL }).url
  useEffect(() => {
    if (route.name !== 'agent-settings') return
    const settingsHash = withAgentCenterParams(`#/agent-center/settings/${route.tab}`)
    if (window.location.hash !== settingsHash)
      window.history.replaceState(null, '', settingsHash)
  }, [route])

  useEffect(() => {
    setPreviewOpen(false)
  }, [route])

  // The project page owns the features list in the desktop app. Keep old
  // agent-center links working by sending them to that page.
  useEffect(() => {
    if (window.agentCenterDesktop && route.name === 'features') navigate({ to: '#/' })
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
  useGlobalShortcuts({
    'toggle-agents': () => {
      setAgentsOpen((open) => !open)
      toggleAgentRail()
    },
    'new-feature': () => setCreateFeatureOpen(true),
    'open-workspace': () => {
      if (!window.agentCenterDesktop) return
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

  if (route.name === 'projects')
    return <ProjectsPage onCurrentProject={() => navigate({ to: '#/' })} />
  const desktopWorkspaceRoute =
    route.name === 'workspace' ||
    route.name === 'feature' ||
    route.name === 'feature-history'
  if (
    window.agentCenterDesktop &&
    (route.name === 'home' || route.name === 'agent-settings' || desktopWorkspaceRoute)
  ) {
    const settings = route.name === 'agent-settings'
    return (
      <ProjectShell
        scroll={!desktopWorkspaceRoute}
        onCreateFeature={() => setCreateFeatureOpen(true)}
        header={
          desktopWorkspaceRoute ? undefined : (
            <ProjectHeader
              current={settings ? 'settings' : 'workspace'}
              onProjects={() => navigate({ to: '#/projects' })}
              onHome={settings ? goHome : () => navigate({ to: '#/workspace' })}
              onNewFeature={() => setCreateFeatureOpen(true)}
              onSettings={
                settings
                  ? () => undefined
                  : () => navigate({ to: '#/agent-center/settings/general' })
              }
            />
          )
        }
      >
        {desktopWorkspaceRoute ? (
          <WorkspacePage
            mainAppUrl={mainAppUrl}
            onProjects={() => navigate({ to: '#/projects' })}
            onProject={() => navigate({ to: '#/' })}
            featureRoute={
              route.name === 'feature' || route.name === 'feature-history'
                ? route
                : undefined
            }
            refreshKey={refreshKey}
            onRefresh={refresh}
            navigate={navigate}
          />
        ) : route.name === 'agent-settings' ? (
          <main className='px-6 py-10'>
            <AgentSettingsPage tab={route.tab} />
          </main>
        ) : (
          <ProjectHomePage
            refreshKey={refreshKey}
            onCreateFeature={() => setCreateFeatureOpen(true)}
            onOpenFeature={(featureId, status) =>
              navigate({
                to: `#/features/${featureId}/${status === 'review' ? 'implement' : 'summary'}`,
              })
            }
          />
        )}
        <NewFeatureDialog
          open={createFeatureOpen}
          onOpenChange={setCreateFeatureOpen}
          onCreated={openCreatedFeature}
        />
      </ProjectShell>
    )
  }

  // Desktop uses the project page for the feature list; wait for the redirect
  // rather than flashing the standalone page.
  if (route.name === 'features' && window.agentCenterDesktop) return null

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
        agentsOpen ? (
          <AgentSidebar onCreateFeature={() => setCreateFeatureOpen(true)} />
        ) : null
      }
    >
      <NewFeatureDialog
        open={createFeatureOpen}
        onOpenChange={setCreateFeatureOpen}
        onCreated={openCreatedFeature}
      />
      <div hidden={!previewOpen && route.name !== 'workspace' && route.name !== 'home'}>
        <PreviewWorkspace target={previewTarget} request={previewRequest} />
      </div>
      <div hidden={previewOpen || route.name === 'workspace' || route.name === 'home'}>
        {route.name === 'home' || route.name === 'workspace' ? null : route.name ===
          'features' ? (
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
          <AgentTypesPage />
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
    </AppShell>
  )
}
