import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import {
  BarChart3Icon,
  GlobeIcon,
  FolderIcon,
  ListChecksIcon,
  LayersIcon,
  SettingsIcon,
  PenLineIcon,
  LayoutDashboardIcon,
  MailIcon,
} from 'lucide-react'

import { TerminalDock } from '@agent-center/modules/workspace/ui/WorkspaceTerminal/TerminalDock'
import { TerminalTabTitle } from '@agent-center/modules/workspace/ui/WorkspaceTerminal/TerminalTabTitle/TerminalTabTitle'
import DockableWorkspace, {
  type DockableWorkspacePanel,
} from '@agent-center/modules/workspace/ui/DockableWorkspace/DockableWorkspace'
import {
  loadDockableWorkspaceLayout,
  normalizeDockableWorkspaceLayout,
} from '@agent-center/modules/workspace/ui/DockableWorkspace/layoutStorage'
import { SourceControlTabTitle } from '@agent-center/modules/sourceControl/ui/SourceControl/SourceControlTabTitle'
import { HandoffsTabTitle } from '@agent-center/modules/handoffs/ui/HandoffsPanel/HandoffsTabTitle/HandoffsTabTitle'
import { PanelTitle } from '@agent-center/components/ui/PanelTitle/PanelTitle'
import {
  HANDOFFS_PANEL_ID,
  registerHandoffsPanelHost,
} from '@agent-center/modules/handoffs/lib/handoffsPanel/handoffsPanel'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../components/ui/dialog'
import { useWorkspaces } from '@agent-center/modules/workspace/lib/workspaceServers/workspaceServers'
import {
  setActiveWorkspaceId,
  useActiveWorkspaceId,
} from '@agent-center/modules/workspace/lib/workspaceScope/workspaceScope'
import { onWorkspaceDiffRequest } from '@agent-center/modules/sourceControl/lib/workspaceDiffRequest/workspaceDiffRequest'
import { StatusBadge } from '../../components/ui/Ui'
import { FeatureDetailSkeleton } from '../FeatureDetailPage/FeatureDetailSkeleton/FeatureDetailSkeleton'
import type { AgentSettingsTab } from '../AgentSettingsPage/AgentSettingsPage'
import { getProjectStartup } from '@agent-center/utils/project/projectStartup/projectStartup'
import {
  publishPanelTabs,
  useHiddenPanels,
} from '@agent-center/utils/navigation/useHiddenPanels/useHiddenPanels'
import { applyHiddenPanels, panelTabOptions } from './utils/panelTabs/panelTabs'
import { migrateWorkspaceLayout } from './utils/migrateWorkspaceLayout/migrateWorkspaceLayout'
import { desktopBridge } from '@agent-center/utils/host/host/host'
import {
  WorkspaceBrowser,
  type WorkspaceFileRequest,
} from './WorkspaceBrowser/WorkspaceBrowser'
import { TerminalWorkspaceSkeleton } from './TerminalWorkspaceSkeleton/TerminalWorkspaceSkeleton'
import { WorkspaceFeaturePanel } from './WorkspaceFeaturePanel/WorkspaceFeaturePanel'
import { useWorkspaceShortcuts } from './useWorkspaceShortcuts/useWorkspaceShortcuts'
import { useWorkspaceApiEvents } from './useWorkspaceApiEvents/useWorkspaceApiEvents'
import { useWorkspaceDevServer } from './useWorkspaceDevServer/useWorkspaceDevServer'
import {
  useWorkspaceFeatureRoute,
  type WorkspaceFeatureRoute,
} from './useWorkspaceFeatureRoute/useWorkspaceFeatureRoute'

const ContentStudio = lazy(() =>
  import('../../modules/content/ui').then((module) => ({
    default: module.ContentStudio,
  })),
)
const FileSearch = lazy(() =>
  import('@agent-center/modules/workspace/ui/FileSearch/FileSearch').then((module) => ({
    default: module.FileSearch,
  })),
)
const FilesPanel = lazy(() =>
  import('@agent-center/modules/workspace/ui/FilesPanel/FilesPanel').then((module) => ({
    default: module.FilesPanel,
  })),
)
const HandoffsPanel = lazy(() =>
  import('@agent-center/modules/handoffs/ui/HandoffsPanel/HandoffsPanel').then(
    (module) => ({
      default: module.HandoffsPanel,
    }),
  ),
)
const HqPanel = lazy(() =>
  import('../../modules/hq/ui').then((module) => ({
    default: module.HqPanel,
  })),
)
const HqAnalytics = lazy(() =>
  import('../../modules/hq/ui').then((module) => ({
    default: module.HqAnalytics,
  })),
)
const EmailClient = lazy(() =>
  import('../../modules/email/ui').then((module) => ({
    default: module.EmailClient,
  })),
)
const SourceControlPanel = lazy(() =>
  import('@agent-center/modules/sourceControl/ui/SourceControl/SourceControlPanel').then(
    (module) => ({
      default: module.SourceControlPanel,
    }),
  ),
)
const WorkspaceNpmScripts = lazy(() =>
  import('@agent-center/modules/workspace/ui/WorkspaceNpmScripts/WorkspaceNpmScripts').then(
    (module) => ({
      default: module.WorkspaceNpmScripts,
    }),
  ),
)
const AgentSettingsPage = lazy(() =>
  import('../AgentSettingsPage/AgentSettingsPage').then((module) => ({
    default: module.AgentSettingsPage,
  })),
)

const workspaceLayoutKey = 'agent-center-workspace-sections-v1'

/** Where every panel but the Browser opens first: a background tab beside it. */
const besideBrowser = {
  defaultPosition: { referencePanel: 'main', direction: 'within' },
  inactive: true,
} satisfies Partial<DockableWorkspacePanel>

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
  const [fileRequest, setFileRequest] = useState<WorkspaceFileRequest | null>(null)
  const fileRequestId = useRef(0)
  const openFileInBrowser = (path: string): void => {
    window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
    setFileRequest({ path, id: ++fileRequestId.current })
  }
  const hiddenPanels = useHiddenPanels()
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
  useWorkspaceApiEvents()

  const featurePending =
    !workspaces && Boolean(props.featureRoute || startupLayout?.panels.feature)
  const featurePanel: DockableWorkspacePanel | null = featureRoute
    ? {
        id: 'feature',
        title: (
          <PanelTitle icon={LayersIcon} label='Feature'>
            {selectedFeature ? (
              <StatusBadge status={selectedFeature.feature.summary.status} />
            ) : null}
          </PanelTitle>
        ),
        label: 'Feature',
        ...besideBrowser,
        content: (
          <WorkspaceFeaturePanel
            route={featureRoute}
            refreshKey={props.refreshKey}
            onRefresh={props.onRefresh}
            onProject={props.onProject}
            navigate={props.navigate}
          />
        ),
      }
    : featurePending
      ? {
          id: 'feature',
          title: 'Feature',
          ...besideBrowser,
          content: (
            <div className='p-6'>
              <FeatureDetailSkeleton
                tab={
                  props.featureRoute?.name === 'feature'
                    ? props.featureRoute.tab
                    : (props.featureRoute?.from ?? 'summary')
                }
              />
            </div>
          ),
        }
      : null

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
        panels={withHiddenPanels([
          {
            id: 'main',
            title: <PanelTitle icon={GlobeIcon} label='Browser' />,
            label: 'Browser',
            scrollable: false,
            content: (
              <WorkspaceBrowser
                workspaces={workspaces}
                workspacesError={workspacesError}
                workspaceId={workspaceId}
                visitedWorkspaces={visitedWorkspaces}
                mainAppUrl={props.mainAppUrl}
                projectFavicon={logo?.favicon}
                devError={devError}
                fileRequest={fileRequest}
                onFileRequestHandled={(id) =>
                  setFileRequest((current) => (current?.id === id ? null : current))
                }
              />
            ),
          },
          ...(featurePanel ? [featurePanel] : []),
          {
            id: 'terminal',
            title: <TerminalTabTitle />,
            label: 'Terminal',
            scrollable: false,
            content: workspaces ? (
              <TerminalDock key={workspaceId} />
            ) : (
              <TerminalWorkspaceSkeleton />
            ),
            ...besideBrowser,
          },
          {
            id: 'files',
            title: <PanelTitle icon={FolderIcon} label='Files' />,
            label: 'Files',
            mountOnFirstShow: true,
            content: <FilesPanel key={workspaceId} />,
            ...besideBrowser,
          },
          {
            id: HANDOFFS_PANEL_ID,
            title: <HandoffsTabTitle />,
            label: 'Handoffs',
            mountOnFirstShow: true,
            scrollable: false,
            content: <HandoffsPanel />,
            ...besideBrowser,
          },
          {
            id: 'hq',
            title: <PanelTitle icon={LayoutDashboardIcon} label='HQ' />,
            label: 'HQ',
            mountOnFirstShow: true,
            scrollable: false,
            content: <HqPanel />,
            ...besideBrowser,
          },
          {
            id: 'analytics',
            title: <PanelTitle icon={BarChart3Icon} label='Analytics' />,
            label: 'Analytics',
            mountOnFirstShow: true,
            scrollable: false,
            content: <HqAnalytics />,
            ...besideBrowser,
          },
          {
            id: 'email',
            title: <PanelTitle icon={MailIcon} label='Email' />,
            label: 'Email',
            mountOnFirstShow: true,
            scrollable: false,
            content: <EmailClient compact />,
            ...besideBrowser,
          },
          {
            id: 'source-code',
            title: <SourceControlTabTitle />,
            label: 'Source Code',
            mountOnFirstShow: true,
            content: (
              <SourceControlPanel
                key={workspaceId}
                inline
                open
                onOpenChange={() => {}}
                diffRequest={diffRequest}
              />
            ),
            ...besideBrowser,
          },
          {
            id: 'npm-scripts',
            title: <PanelTitle icon={ListChecksIcon} label='NPM Scripts' />,
            label: 'NPM Scripts',
            mountOnFirstShow: true,
            content: <WorkspaceNpmScripts key={workspaceId} />,
            ...besideBrowser,
          },
          {
            id: 'content-studio',
            title: <PanelTitle icon={PenLineIcon} label='Content Studio' />,
            label: 'Content Studio',
            mountOnFirstShow: true,
            content: (
              <ContentStudio
                workspaceId={workspaceId}
                onOpenFile={(path) => {
                  if (workspaceId !== 'main') setActiveWorkspaceId('main')
                  openFileInBrowser(path)
                }}
              />
            ),
            ...besideBrowser,
            scrollable: false,
          },
          {
            id: 'settings',
            title: <PanelTitle icon={SettingsIcon} label='Project Settings' />,
            label: 'Project Settings',
            mountOnFirstShow: true,
            content: <AgentSettingsPage tab={settingsTab} />,
            ...besideBrowser,
          },
        ])}
      />
      <Suspense fallback={null}>
        <Dialog
          open={shortcuts.npmScriptsOpen}
          onOpenChange={shortcuts.setNpmScriptsOpen}
        >
          <DialogContent className='flex h-[min(70vh,620px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl'>
            <DialogTitle className='sr-only'>NPM scripts</DialogTitle>
            <DialogDescription className='sr-only'>
              Select a script to run it in a terminal tab.
            </DialogDescription>
            <WorkspaceNpmScripts
              runOnSelect
              onRun={() => shortcuts.setNpmScriptsOpen(false)}
            />
          </DialogContent>
        </Dialog>
        {shortcuts.fileSearchOpen && (
          <FileSearch
            open={shortcuts.fileSearchOpen}
            onOpenChange={shortcuts.setFileSearchOpen}
            onSelect={openFileInBrowser}
          />
        )}
      </Suspense>
    </>
  )
}
