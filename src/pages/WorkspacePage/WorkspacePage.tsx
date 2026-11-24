import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import {
  BotIcon,
  CodeIcon,
  GlobeIcon,
  FolderIcon,
  ListChecksIcon,
  LayersIcon,
} from 'lucide-react'

import { AgentSidebar } from '../AgentCenterPage/AgentCenterPage'
import { WorkspaceDock } from './WorkspaceDock'
import { FileSearch } from '../../components/FileSearch/FileSearch'
import { FilesPanel } from '../../components/FilesPanel/FilesPanel'
import { SourceControlPanel } from '../../components/SourceControl/SourceControlPanel'
import { TerminalDock } from '../../components/WorkspaceTerminal/TerminalDock'
import { TerminalTabTitle } from '../../components/WorkspaceTerminal/TerminalTabTitle/TerminalTabTitle'
import { ProjectSetupSidebar } from '../../components/ProjectSetup/ProjectSetupSidebar'
import { WorkspaceNpmScripts } from '../../components/WorkspaceNpmScripts/WorkspaceNpmScripts'
import DockableWorkspace, {
  type DockableWorkspacePanel,
} from '../../components/DockableWorkspace/DockableWorkspace'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../components/ui/dialog'
import { apiGet } from '../../utils/api'
import { cn } from '../../lib/utils'
import {
  selectWorkspace,
  startWorkspaceDevServer,
  useWorkspaces,
} from '../../lib/workspaceServers'
import {
  setActiveWorkspaceId,
  useActiveWorkspaceId,
} from '../../lib/workspaceScope/workspaceScope'
import type { Route } from '../../hooks/useHashRoute'
import { FeatureDetailPage } from '../FeatureDetailPage/FeatureDetailPage'
import { FeatureHistoryPage } from '../FeatureHistoryPage/FeatureHistoryPage'
import type { FeatureDetailView } from '../../core/presentation/buildFeatureViews/buildFeatureViews'
import { StatusBadge } from '../../components/ui/Ui'

export function WorkspacePage(props: {
  mainAppUrl: string
  onProjects: () => void
  onProject: () => void
  onCreateFeature: () => void
  featureRoute?: Extract<Route, { name: 'feature' | 'feature-history' }>
  refreshKey: number
  onRefresh: () => void
  navigate: (props: { to: string }) => void
}) {
  const [lastFeatureRoute, setLastFeatureRoute] = useState(props.featureRoute)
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
  const { data: workspaces } = useWorkspaces()
  const activeWorkspace = workspaces?.workspaces.find((workspace) =>
    workspaceId === 'main' ? workspace.main : workspace.id === workspaceId,
  )
  useEffect(() => {
    if (workspaces && !activeWorkspace && workspaceId !== 'main')
      setActiveWorkspaceId('main')
  }, [workspaces, activeWorkspace, workspaceId])
  const workspaceFeatureId = activeWorkspace?.branch?.match(
    /^fm\/([a-z0-9-]+)\/feature$/,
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
    activeWorkspace?.branch === `fm/${requestedFeatureRoute.featureId}/feature`
      ? requestedFeatureRoute
      : undefined
  const featurePath = featureRoute
    ? `/api/features/${encodeURIComponent(featureRoute.featureId)}`
    : null
  const { data: selectedFeature } = useSWR<{ feature: FeatureDetailView }>(
    featurePath ? [featurePath, props.refreshKey] : null,
    ([path]: [string, number]) => apiGet({ path }),
    { refreshInterval: 20_000 },
  )
  useEffect(() => {
    if (!props.featureRoute || !workspaces) return
    const workspace = workspaces.workspaces.find(
      (item) => item.branch === `fm/${props.featureRoute?.featureId}/feature`,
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
  const { data: projects } = useSWR(
    'desktop:projects',
    async () => (await window.agentCenterDesktop?.listProjects()) ?? { projects: [] },
  )
  const projectFavicon = projects?.projects.find(
    (project) =>
      project.path === workspaces?.workspaces.find((workspace) => workspace.main)?.path,
  )?.favicon
  const [fileSearchOpen, setFileSearchOpen] = useState(false)
  const [fileRequest, setFileRequest] = useState<{ path: string; id: number } | null>(
    null,
  )
  const fileRequestId = useRef(0)
  const [npmScriptsOpen, setNpmScriptsOpen] = useState(false)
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
    const unsubscribe = window.agentCenterDesktop?.onOpenFileSearchRequest?.(() =>
      setFileSearchOpen(true),
    )
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      unsubscribe?.()
    }
  }, [])
  useEffect(() => {
    const source = new EventSource('/api/events')
    source.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as {
          type?: unknown
          path?: unknown
          line?: unknown
          column?: unknown
        }
        if (data.type !== 'open-file' || typeof data.path !== 'string') return
        window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
        window.dispatchEvent(
          new CustomEvent('workspace-open-file', {
            detail: {
              path: data.path,
              ...(typeof data.line === 'number' ? { line: data.line } : {}),
              ...(typeof data.column === 'number' ? { column: data.column } : {}),
            },
          }),
        )
        // The inspected line is opened from the preview, so the click leaves
        // focus there or in another window. Take it back so the editor keeps
        // the caret the reveal just placed.
        window.agentCenterDesktop?.focusWindow?.()
      } catch {
        /* Ignore malformed events. */
      }
    }
    return () => source.close()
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
    const unsubscribe = window.agentCenterDesktop?.onOpenNpmScriptsRequest?.(open)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      unsubscribe?.()
    }
  }, [])

  const sidebar = (
    <AgentSidebar
      docked
      onCreateFeature={props.onCreateFeature}
      workspace={{
        projectName: workspaces?.name ?? 'Project',
        name: activeWorkspace?.name ?? 'Main',
        id: workspaceId,
        branch: activeWorkspace?.branch ?? null,
        featureId: workspaceFeatureId ?? null,
        onProjects: props.onProjects,
        onProject: props.onProject,
      }}
    />
  )
  const main = (
    <main className='flex h-full min-h-0 min-w-0 flex-col'>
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
    </main>
  )
  const featurePanel: DockableWorkspacePanel | null = featureRoute
    ? {
        id: 'feature',
        title: (
          <span className='inline-flex items-center gap-2'>
            <LayersIcon aria-hidden='true' className='size-4' />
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
                onAgents={() =>
                  window.dispatchEvent(
                    new CustomEvent('workspace-show-panel', { detail: 'agents' }),
                  )
                }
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
    : null

  // Match the default split (about 30% for Agents) to the window size.
  const agentsInitialWidth =
    typeof window === 'undefined'
      ? 432
      : Math.round(Math.min(520, Math.max(360, window.innerWidth * 0.3)))

  return (
    <div className='flex h-screen min-h-0 overflow-hidden bg-background text-foreground'>
      <ProjectSetupSidebar />
      <DockableWorkspace
        storageKey='agent-center-workspace-sections-v1'
        layoutVersion={5}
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
        activePanel={featureRoute ? 'feature' : undefined}
        activePanelKey={featureRoute ? JSON.stringify(featureRoute) : undefined}
        panels={[
          {
            id: 'agents',
            title: (
              <span className='inline-flex items-center gap-2'>
                <BotIcon aria-hidden='true' className='size-4' />
                Agents
              </span>
            ),
            label: 'Agents',
            content: sidebar,
            initialWidth: agentsInitialWidth,
          },
          {
            id: 'main',
            title: (
              <span className='inline-flex items-center gap-1.5'>
                <GlobeIcon aria-hidden='true' className='size-3.5' />
                Browser
              </span>
            ),
            label: 'Browser',
            scrollable: false,
            content: main,
            defaultPosition: { referencePanel: 'agents', direction: 'right' },
          },
          ...(featurePanel ? [featurePanel] : []),
          {
            id: 'terminal',
            title: <TerminalTabTitle />,
            label: 'Terminal',
            scrollable: false,
            content: <TerminalDock key={workspaceId} />,
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
          {
            id: 'files',
            title: (
              <span className='inline-flex items-center gap-2'>
                <FolderIcon aria-hidden='true' className='size-4' />
                Files
              </span>
            ),
            label: 'Files',
            content: <FilesPanel key={workspaceId} />,
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
          {
            id: 'source-code',
            title: (
              <span className='inline-flex items-center gap-2'>
                <CodeIcon aria-hidden='true' className='size-4' />
                Source Code
              </span>
            ),
            label: 'Source Code',
            content: (
              <SourceControlPanel key={workspaceId} inline open onOpenChange={() => {}} />
            ),
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
          {
            id: 'npm-scripts',
            title: (
              <span className='inline-flex items-center gap-2'>
                <ListChecksIcon aria-hidden='true' className='size-4' />
                NPM Scripts
              </span>
            ),
            label: 'NPM Scripts',
            content: <WorkspaceNpmScripts key={workspaceId} />,
            defaultPosition: { referencePanel: 'main', direction: 'within' },
            inactive: true,
          },
        ]}
      />
      <Dialog open={npmScriptsOpen} onOpenChange={setNpmScriptsOpen}>
        <DialogContent className='flex h-[min(70vh,620px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl'>
          <DialogTitle className='sr-only'>NPM scripts</DialogTitle>
          <DialogDescription className='sr-only'>
            Select a script to run it in a terminal tab.
          </DialogDescription>
          <WorkspaceNpmScripts runOnSelect onRun={() => setNpmScriptsOpen(false)} />
        </DialogContent>
      </Dialog>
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
    </div>
  )
}
