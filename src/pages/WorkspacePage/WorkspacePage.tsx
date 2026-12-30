import { Suspense, useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import DockableWorkspace, {
  type DockableWorkspacePanel,
} from '../../modules/workspace/ui/DockableWorkspace/DockableWorkspace'
import {
  loadDockableWorkspaceLayout,
  normalizeDockableWorkspaceLayout,
} from '../../modules/workspace/ui/DockableWorkspace/layoutStorage'
import { registerHandoffsPanelHost } from '../../modules/handoffs/lib/handoffsPanel/handoffsPanel'
import { useWorkspaces } from '../../modules/workspace/lib/workspaceServers/workspaceServers'
import {
  setActiveWorkspaceId,
  useActiveWorkspaceId,
} from '../../modules/workspace/lib/workspaceScope/workspaceScope'
import { onWorkspaceDiffRequest } from '../../modules/sourceControl/lib/workspaceDiffRequest/workspaceDiffRequest'
import type { AgentSettingsTab } from '../AgentSettingsPage/AgentSettingsPage'
import { getProjectStartup } from '../../utils/project/projectStartup/projectStartup'
import {
  publishPanelTabs,
  useHiddenPanels,
} from '../../utils/navigation/useHiddenPanels/useHiddenPanels'
import { applyHiddenPanels, panelTabOptions } from './utils/panelTabs/panelTabs'
import { migrateWorkspaceLayout } from './utils/migrateWorkspaceLayout/migrateWorkspaceLayout'
import { desktopBridge } from '../../utils/host/host/host'
import { type WorkspaceFileRequest } from './WorkspaceBrowser/WorkspaceBrowser'
import { useWorkspaceShortcuts } from './useWorkspaceShortcuts/useWorkspaceShortcuts'
import {
  WorkspaceDialogs,
  workspaceFeaturePanel,
  workspacePanels,
} from './WorkspacePanels/WorkspacePanels'
import { useWorkspaceApiEvents } from './useWorkspaceApiEvents/useWorkspaceApiEvents'
import { useWorkspaceDevServer } from './useWorkspaceDevServer/useWorkspaceDevServer'
import {
  useWorkspaceFeatureRoute,
  type WorkspaceFeatureRoute,
} from './useWorkspaceFeatureRoute/useWorkspaceFeatureRoute'

const workspaceLayoutKey = 'agent-center-workspace-sections-v1'

/** The project's saved workspace and layout, kept in step with the active workspace. */
function useWorkspaceStartup() {
  const workspaceId = useActiveWorkspaceId()
  const [visitedWorkspaces, setVisitedWorkspaces] = useState<string[]>([workspaceId])
  useEffect(() => {
    setVisitedWorkspaces((current) =>
      current.includes(workspaceId) ? current : [...current, workspaceId],
    )
  }, [workspaceId])
  const startup = getProjectStartup()
  const { data: workspaces, error: workspacesError } = useWorkspaces()
  const [startupLayout] = useState(() => {
    const layout = normalizeDockableWorkspaceLayout({
      layout: startup?.sectionsLayout,
    }).layout
    return (
      layout ?? loadDockableWorkspaceLayout({ storageKey: workspaceLayoutKey }).layout
    )
  })
  const activeWorkspace = workspaces?.workspaces.find((workspace) =>
    workspaceId === 'main' ? workspace.main : workspace.id === workspaceId,
  )
  useEffect(() => {
    if (workspaces && !activeWorkspace && workspaceId !== 'main')
      setActiveWorkspaceId('main')
  }, [workspaces, activeWorkspace, workspaceId])
  const saveStartup = desktopBridge()?.saveProjectStartup
  const workspaceName = activeWorkspace?.name
  useEffect(() => {
    if (!saveStartup || !workspaceName) return
    void saveStartup({
      workspaceId,
      workspaceName,
    }).catch(() => undefined)
  }, [saveStartup, workspaceId, workspaceName])
  return {
    workspaceId,
    visitedWorkspaces,
    startup,
    workspaces,
    workspacesError,
    startupLayout,
    activeWorkspace,
  }
}

/** Requests from elsewhere to show a file in the Browser or a diff in Source Code. */
function useWorkspaceRequests() {
  const [fileRequest, setFileRequest] = useState<WorkspaceFileRequest | null>(null)
  const fileRequestId = useRef(0)
  const openFileInBrowser = (path: string): void => {
    window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
    setFileRequest({ path, id: ++fileRequestId.current })
  }
  // Contextual "View handoff" actions open the panel only where it exists.
  useEffect(() => registerHandoffsPanelHost().unregister, [])
  const [diffRequest, setDiffRequest] = useState<{ path: string; id: number } | null>(
    null,
  )
  const diffRequestId = useRef(0)
  useEffect(
    () =>
      onWorkspaceDiffRequest((path) => {
        window.dispatchEvent(
          new CustomEvent('workspace-show-panel', { detail: 'source-code' }),
        )
        setDiffRequest({ path, id: ++diffRequestId.current })
      }),
    [],
  )
  return { fileRequest, setFileRequest, openFileInBrowser, diffRequest }
}

export function WorkspacePage(props: {
  mainAppUrl: string
  onProjects: () => void
  onProject: () => void
  featureRoute?: WorkspaceFeatureRoute
  /** Set while the settings route is open; it brings the Settings panel forward. */
  settingsTab?: AgentSettingsTab
  studioScope?: 'active'
  refreshKey: number
  onRefresh: () => void
  navigate: (props: { to: string }) => void
}) {
  // The Settings panel keeps its last tab after the route moves on.
  const [settingsTab, setSettingsTab] = useState<AgentSettingsTab>(
    props.settingsTab ?? 'general',
  )
  useEffect(() => {
    if (props.settingsTab) setSettingsTab(props.settingsTab)
  }, [props.settingsTab])
  const {
    workspaceId,
    visitedWorkspaces,
    startup,
    workspaces,
    workspacesError,
    startupLayout,
    activeWorkspace,
  } = useWorkspaceStartup()
  const { featureRoute, selectedFeature } = useWorkspaceFeatureRoute({
    featureRoute: props.featureRoute,
    workspaces,
    activeWorkspace,
    workspaceId,
    refreshKey: props.refreshKey,
  })
  const { devError } = useWorkspaceDevServer({ workspace: activeWorkspace })
  const { data: logo } = useSWR(
    startup && workspaces ? 'desktop:project-logo' : null,
    () => desktopBridge()?.projectLogo?.(),
  )
  const shortcuts = useWorkspaceShortcuts()
  const { fileRequest, setFileRequest, openFileInBrowser, diffRequest } =
    useWorkspaceRequests()
  const hiddenPanels = useHiddenPanels()
  useWorkspaceApiEvents()

  const featurePending =
    !workspaces && Boolean(props.featureRoute || startupLayout?.panels.feature)
  const featurePanel = workspaceFeaturePanel({
    featureRoute,
    selectedFeature,
    requestedRoute: props.featureRoute,
    featurePending,
    refreshKey: props.refreshKey,
    onRefresh: props.onRefresh,
    onProject: props.onProject,
    navigate: props.navigate,
  })

  const activePanel = props.studioScope
    ? 'content-studio'
    : props.settingsTab
      ? 'settings'
      : props.featureRoute && featurePanel
        ? 'feature'
        : undefined
  const withHiddenPanels = (panels: DockableWorkspacePanel[]) => {
    publishPanelTabs(panelTabOptions({ panels }))
    return applyHiddenPanels({ panels, hidden: hiddenPanels, activePanel })
  }
  useEffect(() => {
    return desktopBridge()?.onPreviewFocusTab?.((request) => {
      if (
        !request.tabId.startsWith('workspace-') ||
        request.tabId.startsWith('workspace-global-')
      )
        return
      if (props.settingsTab || props.studioScope || props.featureRoute)
        props.navigate({ to: '#/workspace' })
    })
  }, [props.settingsTab, props.studioScope, props.featureRoute, props.navigate])
  return (
    <>
      <DockableWorkspace
        storageKey={workspaceLayoutKey}
        layoutVersion={6}
        startupLayout={desktopBridge() && !startup ? undefined : startupLayout}
        layoutPending={!workspaces}
        migrateLayout={migrateWorkspaceLayout}
        className='min-h-0 min-w-0 flex-1'
        activePanel={activePanel}
        onActivePanelChange={(panelId) => {
          if (panelId === 'content-studio' && props.featureRoute) {
            props.navigate({
              to:
                '#/workspace?agentFeature=' +
                encodeURIComponent(props.featureRoute.featureId),
            })
            return
          }
          // Leaving Settings ends the settings route, so the next settings
          // link changes the URL and brings the panel back to the front.
          if (
            (props.settingsTab && panelId !== 'settings') ||
            (props.studioScope && panelId !== 'content-studio')
          )
            props.navigate({ to: '#/workspace' })
        }}
        activePanelKey={
          props.studioScope ??
          (props.settingsTab
            ? `settings:${props.settingsTab}`
            : props.featureRoute && featureRoute
              ? JSON.stringify(featureRoute)
              : undefined)
        }
        panels={withHiddenPanels(
          workspacePanels({
            workspaces,
            workspacesError,
            workspaceId,
            visitedWorkspaces,
            mainAppUrl: props.mainAppUrl,
            projectFavicon: logo?.favicon,
            devError,
            fileRequest,
            setFileRequest,
            featurePanel,
            diffRequest,
            openFileInBrowser,
            settingsTab,
          }),
        )}
      />
      <Suspense fallback={null}>
        <WorkspaceDialogs shortcuts={shortcuts} openFileInBrowser={openFileInBrowser} />
      </Suspense>
    </>
  )
}
