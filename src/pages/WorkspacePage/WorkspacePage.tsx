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

import { WorkspaceDock } from './WorkspaceDock'
import { TerminalDock } from '../../components/WorkspaceTerminal/TerminalDock'
import { TerminalTabTitle } from '../../components/WorkspaceTerminal/TerminalTabTitle/TerminalTabTitle'
import { SourceControlTabTitle } from '../../components/SourceControl/SourceControlTabTitle'
import { HandoffsTabTitle } from '../../components/HandoffsPanel/HandoffsTabTitle/HandoffsTabTitle'
import {
  HANDOFFS_PANEL_ID,
  registerHandoffsPanelHost,
} from '../../lib/handoffsPanel/handoffsPanel'
import { openAgentRail } from '../../hooks/useAgentRailOpen/useAgentRailOpen'
import DockableWorkspace, {
  type DockableWorkspacePanel,
} from '../../components/DockableWorkspace/DockableWorkspace'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../components/ui/dialog'
import {
  dispatchWorkspaceProjectFileChanged,
  dispatchWorkspaceProjectFilesChanged,
} from '../../lib/workspaceProjectFile/workspaceProjectFile'
import { apiGet } from '../../utils/api'
import { cn } from '../../lib/utils'
import {
  selectWorkspace,
  startWorkspaceDevServer,
  useWorkspaces,
} from '../../lib/workspaceServers'
import { onWorkspaceDiffRequest } from '../../lib/workspaceDiffRequest/workspaceDiffRequest'
import {
  setActiveWorkspaceId,
  useActiveWorkspaceId,
} from '../../lib/workspaceScope/workspaceScope'
import type { Route } from '../../hooks/useHashRoute'
import type { FeatureDetailView } from '../../core/presentation/buildFeatureViews/buildFeatureViews'
import { StatusBadge } from '../../components/ui/Ui'
import { Skeleton } from '../../components/ui/skeleton'
import { FeatureDetailSkeleton } from '../FeatureDetailPage/FeatureDetailSkeleton/FeatureDetailSkeleton'
import { subscribeApiEvents } from '../../lib/apiEvents/subscribeApiEvents/subscribeApiEvents'
import type { AgentSettingsTab } from '../AgentSettingsPage/AgentSettingsPage'
import { getProjectStartup } from '../../lib/projectStartup/projectStartup'
import {
  loadDockableWorkspaceLayout,
  normalizeDockableWorkspaceLayout,
} from '../../components/DockableWorkspace/layoutStorage'
import {
  publishPanelTabs,
  useHiddenPanels,
} from '../../hooks/useHiddenPanels/useHiddenPanels'
import { applyHiddenPanels, panelTabOptions } from './utils/panelTabs/panelTabs'
import { desktopBridge } from '../../lib/host/host'

const ContentStudio = lazy(() =>
  import('../../modules/content/ui').then((module) => ({
    default: module.ContentStudio,
  })),
)
const FileSearch = lazy(() =>
  import('../../components/FileSearch/FileSearch').then((module) => ({
    default: module.FileSearch,
  })),
)
const FilesPanel = lazy(() =>
  import('../../components/FilesPanel/FilesPanel').then((module) => ({
    default: module.FilesPanel,
  })),
)
const HandoffsPanel = lazy(() =>
  import('../../components/HandoffsPanel/HandoffsPanel').then((module) => ({
    default: module.HandoffsPanel,
  })),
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
  import('../../components/SourceControl/SourceControlPanel').then((module) => ({
    default: module.SourceControlPanel,
  })),
)
const WorkspaceNpmScripts = lazy(() =>
  import('../../components/WorkspaceNpmScripts/WorkspaceNpmScripts').then((module) => ({
    default: module.WorkspaceNpmScripts,
  })),
)
const FeatureDetailPage = lazy(() =>
  import('../FeatureDetailPage/FeatureDetailPage').then((module) => ({
    default: module.FeatureDetailPage,
  })),
)
const FeatureHistoryPage = lazy(() =>
  import('../FeatureHistoryPage/FeatureHistoryPage').then((module) => ({
    default: module.FeatureHistoryPage,
  })),
)

const AgentSettingsPage = lazy(() =>
  import('../AgentSettingsPage/AgentSettingsPage').then((module) => ({
    default: module.AgentSettingsPage,
  })),
)

const workspaceLayoutKey = 'agent-center-workspace-sections-v1'

export function WorkspacePage(props: {
  mainAppUrl: string
  onProjects: () => void
  onProject: () => void
  featureRoute?: Extract<Route, { name: 'feature' | 'feature-history' }>
  /** Set while the settings route is open; it brings the Settings panel forward. */
  settingsTab?: AgentSettingsTab
  studioScope?: 'active'
  refreshKey: number
  onRefresh: () => void
  navigate: (props: { to: string }) => void
}) {
  const [lastFeatureRoute, setLastFeatureRoute] = useState(props.featureRoute)
  // The Settings panel keeps its last tab after the route moves on.
  const [settingsTab, setSettingsTab] = useState<AgentSettingsTab>(
    props.settingsTab ?? 'general',
  )
  useEffect(() => {
    if (props.settingsTab) setSettingsTab(props.settingsTab)
  }, [props.settingsTab])
  useEffect(() => {
    if (props.featureRoute) setLastFeatureRoute(props.featureRoute)
  }, [props.featureRoute])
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
  const workspaceFeatureId = activeWorkspace?.branch?.match(
    /^ac\/([a-z0-9-]+)\/feature$/,
  )?.[1]
  const requestedFeatureRoute =
    props.featureRoute ??
    (lastFeatureRoute?.featureId === workspaceFeatureId
      ? lastFeatureRoute
      : workspaceFeatureId
        ? {
            name: 'feature' as const,
            featureId: workspaceFeatureId,
            tab: 'summary' as const,
          }
        : undefined)
  const featureRoute =
    requestedFeatureRoute &&
    activeWorkspace?.branch === `ac/${requestedFeatureRoute.featureId}/feature`
      ? requestedFeatureRoute
      : undefined
  const featurePath = featureRoute
    ? `/api/features/${encodeURIComponent(featureRoute.featureId)}`
    : null
  const { data: selectedFeature } = useSWR<{ feature: FeatureDetailView }>(
    featurePath ? [featurePath, props.refreshKey] : null,
    ([path]: [string, number]) => apiGet({ path }),
    // Same key as the feature page's resource, which live events keep fresh.
  )
  useEffect(() => {
    if (!props.featureRoute || !workspaces) return
    const workspace = workspaces.workspaces.find(
      (item) => item.branch === `ac/${props.featureRoute?.featureId}/feature`,
    )
    if (workspace && workspace.id !== workspaceId) void selectWorkspace(workspace)
  }, [props.featureRoute?.featureId, workspaces, workspaceId])
  const dev = activeWorkspace && !activeWorkspace.main ? activeWorkspace.dev : null
  // Main is served by the project's own development server; a worktree needs
  // the dev process Agent Center boots for it.
  const [devError, setDevError] = useState<string | null>(null)
  const startRequested = useRef<string | null>(null)
  useEffect(() => {
    if (!activeWorkspace || activeWorkspace.main) return
    if (dev && dev.status !== 'stopped') return
    if (startRequested.current === activeWorkspace.id) return
    startRequested.current = activeWorkspace.id
    let disposed = false
    setDevError(null)
    void startWorkspaceDevServer(activeWorkspace.id).catch((error: unknown) => {
      if (disposed) return
      setDevError(error instanceof Error ? error.message : String(error))
    })
    return () => {
      disposed = true
    }
  }, [activeWorkspace, dev])
  const { data: logo } = useSWR(
    startup && workspaces ? 'desktop:project-logo' : null,
    () => desktopBridge()?.projectLogo?.(),
  )
  const projectFavicon = logo?.favicon
  const [fileSearchOpen, setFileSearchOpen] = useState(false)
  const [fileRequest, setFileRequest] = useState<{
    path: string
    id: number
  } | null>(null)
  const fileRequestId = useRef(0)
  const [npmScriptsOpen, setNpmScriptsOpen] = useState(false)
  const hiddenPanels = useHiddenPanels()
  // Contextual "View handoff" actions open the panel only where it exists.
  useEffect(() => registerHandoffsPanelHost().unregister, [])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.altKey ||
        event.shiftKey
      )
        return
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'p') return
      event.preventDefault()
      event.stopPropagation()
      setFileSearchOpen(true)
    }
    window.addEventListener('keydown', onKeyDown, true)
    const unsubscribe = desktopBridge()?.onOpenFileSearchRequest?.(() =>
      setFileSearchOpen(true),
    )
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      unsubscribe?.()
    }
  }, [])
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
  useEffect(() => {
    const subscription = subscribeApiEvents({
      listener: (event) => {
        if (event.type === 'project-file-changed' && typeof event.path === 'string') {
          dispatchWorkspaceProjectFileChanged(event.path)
          return
        }
        // Files changed outside Agent Center (agents, terminals, other editors).
        if (event.type === 'project-files-changed' && Array.isArray(event.paths)) {
          dispatchWorkspaceProjectFilesChanged({
            paths: event.paths.filter((path): path is string => typeof path === 'string'),
            structural: event.structural === true,
          })
          return
        }
        if (event.type !== 'open-file' || typeof event.path !== 'string') return
        window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
        window.dispatchEvent(
          new CustomEvent('workspace-open-file', {
            detail: {
              path: event.path,
              ...(typeof event.line === 'number' ? { line: event.line } : {}),
              ...(typeof event.column === 'number' ? { column: event.column } : {}),
            },
          }),
        )
        // The inspected line is opened from the preview, so the click leaves
        // focus there or in another window. Take it back so the editor keeps
        // the caret the reveal just placed.
        desktopBridge()?.focusWindow?.()
      },
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    const open = () => setNpmScriptsOpen(true)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return
      if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
      if (event.code !== 'KeyA') return
      event.preventDefault()
      event.stopPropagation()
      open()
    }
    window.addEventListener('keydown', onKeyDown, true)
    const unsubscribe = desktopBridge()?.onOpenNpmScriptsRequest?.(open)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      unsubscribe?.()
    }
  }, [])

  const main = (
    <div className='flex h-full min-h-0 min-w-0 flex-col'>
      {!workspaces &&
        (workspacesError ? (
          <p role='alert' className='p-4 text-sm text-destructive'>
            Could not load the browser workspace.
          </p>
        ) : (
          <div
            role='status'
            aria-label='Loading browser workspace'
            className='flex min-h-0 flex-1 flex-col'
          >
            <div className='flex h-9 shrink-0 items-center gap-2 border-b border-border px-3'>
              <Skeleton className='h-5 w-28 rounded-md' />
              <Skeleton className='h-5 w-24 rounded-md' />
            </div>
            <div className='flex h-10 shrink-0 items-center gap-2 border-b border-border px-3'>
              <Skeleton className='size-6 rounded-md' />
              <Skeleton className='size-6 rounded-md' />
              <Skeleton className='h-7 flex-1 rounded-md' />
            </div>
            <div className='min-h-0 flex-1 p-3'>
              <Skeleton className='size-full rounded-lg' />
            </div>
          </div>
        ))}
      {(workspaces?.workspaces ?? [])
        .filter(
          (workspace) =>
            visitedWorkspaces.includes(workspace.id) || workspace.id === workspaceId,
        )
        .map((workspace) => {
          const active = workspace.id === workspaceId
          const error = workspace.id === workspaceId ? devError : null
          return (
            <div
              key={workspace.id}
              hidden={!active}
              className={cn('min-h-0 flex-1', active ? 'flex flex-col' : 'hidden')}
            >
              <WorkspaceDock
                active={active}
                projectName={workspace.name}
                mainProjectUrl={workspaces?.baseUrl || props.mainAppUrl}
                mainProjectName={workspaces?.name ?? 'Project'}
                projectUrl={
                  (workspace.main ? workspaces?.baseUrl : workspace.dev?.url) ||
                  props.mainAppUrl
                }
                projectFavicon={projectFavicon}
                workspaceId={workspace.id}
                workspaceName={workspace.name}
                projectStarting={!workspace.main && !workspace.dev && !error}
                projectMessage={workspace.dev?.message ?? error ?? undefined}
                fileRequest={active ? fileRequest : null}
                onFileRequestHandled={(id) =>
                  setFileRequest((current) => (current?.id === id ? null : current))
                }
              />
            </div>
          )
        })}
    </div>
  )
  const featurePending =
    !workspaces && Boolean(props.featureRoute || startupLayout?.panels.feature)
  const featurePanel: DockableWorkspacePanel | null = featureRoute
    ? {
        id: 'feature',
        title: (
          <span className='inline-flex items-center gap-2'>
            <LayersIcon aria-hidden='true' className='size-3.5' />
            Feature
            {selectedFeature ? (
              <StatusBadge status={selectedFeature.feature.summary.status} />
            ) : null}
          </span>
        ),
        label: 'Feature',
        defaultPosition: { referencePanel: 'main', direction: 'within' },
        inactive: true,
        content: (
          <div className='p-6'>
            {featureRoute.name === 'feature-history' ? (
              <FeatureHistoryPage
                key={featureRoute.featureId}
                featureId={featureRoute.featureId}
                refreshKey={props.refreshKey}
                onBack={() =>
                  props.navigate({
                    to: `#/features/${featureRoute.featureId}/${featureRoute.from ?? 'summary'}`,
                  })
                }
              />
            ) : (
              <FeatureDetailPage
                key={featureRoute.featureId}
                featureId={featureRoute.featureId}
                tab={featureRoute.tab}
                taskFilter={featureRoute.taskFilter}
                taskId={featureRoute.taskId}
                refreshKey={props.refreshKey}
                embedded
                onRefresh={props.onRefresh}
                onBack={props.onProject}
                onAgents={openAgentRail}
                onRemoved={() => {
                  props.onRefresh()
                  props.onProject()
                }}
                onTabChange={(tab) =>
                  props.navigate({
                    to: `#/features/${featureRoute.featureId}/${tab}`,
                  })
                }
                onHistory={(tab) =>
                  props.navigate({
                    to: `#/features/${featureRoute.featureId}/history?from=${tab}`,
                  })
                }
                onOpenTasks={(query) =>
                  props.navigate({
                    to: `#/features/${featureRoute.featureId}/tasks${query ? `?${query}` : ''}`,
                  })
                }
                onReviewTaskChange={(taskId) =>
                  props.navigate({
                    to: `#/features/${featureRoute.featureId}/implement?task=${encodeURIComponent(taskId)}`,
                  })
                }
              />
            )}
          </div>
        ),
      }
    : featurePending
      ? {
          id: 'feature',
          title: 'Feature',
          defaultPosition: { referencePanel: 'main', direction: 'within' },
          inactive: true,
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

  const withHiddenPanels = (panels: DockableWorkspacePanel[]) => {
    publishPanelTabs(panelTabOptions({ panels }))
    return applyHiddenPanels({ panels, hidden: hiddenPanels, activePanel })
  }
  const activePanel = props.studioScope
    ? 'content-studio'
    : props.settingsTab
      ? 'settings'
      : props.featureRoute && featurePanel
        ? 'feature'
        : undefined
  return (
    <>
      <DockableWorkspace
        storageKey={workspaceLayoutKey}
        layoutVersion={6}
        startupLayout={desktopBridge() && !startup ? undefined : startupLayout}
        layoutPending={!workspaces}
        migrateLayout={(props) => {
          const files = props.api.getPanel('files')
          const main = props.api.getPanel('main')
          if (!files || !main) return
          const group = main.api.group
          const terminal = props.api.getPanel('terminal')
          const anchor = terminal?.api.group === group ? terminal : main
          const anchorIndex = group.panels.findIndex((panel) => panel.id === anchor.id)
          const filesIndex = group.panels.findIndex((panel) => panel.id === 'files')
          const targetIndex = anchorIndex + 1
          if (files.api.group === group && filesIndex === targetIndex) return
          files.api.moveTo({
            group,
            position: 'center',
            index: targetIndex,
            skipSetActive: true,
          })
        }}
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
            title: (
              <span className='inline-flex items-center gap-2'>
                <GlobeIcon aria-hidden='true' className='size-3.5' />
                Browser
              </span>
            ),
            label: 'Browser',
            scrollable: false,
            content: main,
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
              <div
                role='status'
                aria-label='Loading terminal workspace'
                className='flex size-full flex-col'
              >
                <div className='flex h-9 shrink-0 items-center gap-2 border-b border-border px-3'>
                  <Skeleton className='h-5 w-24 rounded-md' />
                  <Skeleton className='size-6 rounded-md' />
                </div>
                <div className='flex min-h-0 flex-1 flex-col gap-2 p-3'>
                  {[
                    'w-48',
                    'w-72 max-w-full',
                    'w-56 max-w-full',
                    'w-80 max-w-full',
                    'w-40',
                    'w-64 max-w-full',
                  ].map((widthClass, index) => (
                    <Skeleton key={index} className={`h-3.5 ${widthClass}`} />
                  ))}
                </div>
              </div>
            ),
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
          {
            id: 'files',
            title: (
              <span className='inline-flex items-center gap-2'>
                <FolderIcon aria-hidden='true' className='size-3.5' />
                Files
              </span>
            ),
            label: 'Files',
            mountOnFirstShow: true,
            content: <FilesPanel key={workspaceId} />,
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
          {
            id: HANDOFFS_PANEL_ID,
            title: <HandoffsTabTitle />,
            label: 'Handoffs',
            mountOnFirstShow: true,
            scrollable: false,
            content: <HandoffsPanel />,
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
          {
            id: 'hq',
            title: (
              <span className='inline-flex items-center gap-2'>
                <LayoutDashboardIcon aria-hidden='true' className='size-3.5' />
                HQ
              </span>
            ),
            label: 'HQ',
            mountOnFirstShow: true,
            scrollable: false,
            content: <HqPanel />,
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
          {
            id: 'analytics',
            title: (
              <span className='inline-flex items-center gap-2'>
                <BarChart3Icon aria-hidden='true' className='size-3.5' />
                Analytics
              </span>
            ),
            label: 'Analytics',
            mountOnFirstShow: true,
            scrollable: false,
            content: <HqAnalytics />,
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
          {
            id: 'email',
            title: (
              <span className='inline-flex items-center gap-2'>
                <MailIcon aria-hidden='true' className='size-3.5' />
                Email
              </span>
            ),
            label: 'Email',
            mountOnFirstShow: true,
            scrollable: false,
            content: <EmailClient compact />,
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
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
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
          {
            id: 'npm-scripts',
            title: (
              <span className='inline-flex items-center gap-2'>
                <ListChecksIcon aria-hidden='true' className='size-3.5' />
                NPM Scripts
              </span>
            ),
            label: 'NPM Scripts',
            mountOnFirstShow: true,
            content: <WorkspaceNpmScripts key={workspaceId} />,
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
          {
            id: 'content-studio',
            title: (
              <span className='inline-flex items-center gap-2'>
                <PenLineIcon aria-hidden='true' className='size-3.5' />
                Content Studio
              </span>
            ),
            label: 'Content Studio',
            mountOnFirstShow: true,
            content: (
              <ContentStudio
                workspaceId={workspaceId}
                onOpenFile={(path) => {
                  if (workspaceId !== 'main') setActiveWorkspaceId('main')
                  window.dispatchEvent(
                    new CustomEvent('workspace-show-panel', { detail: 'main' }),
                  )
                  setFileRequest({ path, id: ++fileRequestId.current })
                }}
              />
            ),
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
            scrollable: false,
          },
          {
            id: 'settings',
            title: (
              <span className='inline-flex items-center gap-2'>
                <SettingsIcon aria-hidden='true' className='size-3.5' />
                Project Settings
              </span>
            ),
            label: 'Project Settings',
            mountOnFirstShow: true,
            content: <AgentSettingsPage tab={settingsTab} />,
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
        ])}
      />
      <Suspense fallback={null}>
        <Dialog open={npmScriptsOpen} onOpenChange={setNpmScriptsOpen}>
          <DialogContent className='flex h-[min(70vh,620px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl'>
            <DialogTitle className='sr-only'>NPM scripts</DialogTitle>
            <DialogDescription className='sr-only'>
              Select a script to run it in a terminal tab.
            </DialogDescription>
            <WorkspaceNpmScripts runOnSelect onRun={() => setNpmScriptsOpen(false)} />
          </DialogContent>
        </Dialog>
        {fileSearchOpen && (
          <FileSearch
            open={fileSearchOpen}
            onOpenChange={setFileSearchOpen}
            onSelect={(path) => {
              window.dispatchEvent(
                new CustomEvent('workspace-show-panel', { detail: 'main' }),
              )
              setFileRequest({ path, id: ++fileRequestId.current })
            }}
          />
        )}
      </Suspense>
    </>
  )
}
