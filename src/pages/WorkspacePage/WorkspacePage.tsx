import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import {
  BotIcon,
  CodeIcon,
  GlobeIcon,
  FolderIcon,
  ListChecksIcon,
  LayersIcon,
  TerminalIcon,
} from 'lucide-react'

import { AgentSidebar } from '../AgentCenterPage/AgentCenterPage'
import { WorkspaceDock } from './WorkspaceDock'
import { FileSearch } from '../../components/FileSearch/FileSearch'
import { FilesPanel } from '../../components/FilesPanel/FilesPanel'
import { SourceControlPanel } from '../../components/SourceControl/SourceControlPanel'
import { TerminalDock } from '../../components/WorkspaceTerminal/TerminalDock'
import { WorkspaceNpmScripts } from '../../components/WorkspaceNpmScripts/WorkspaceNpmScripts'
import DockableWorkspace from '../../components/DockableWorkspace/DockableWorkspace'
import { Button } from '../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../components/ui/dialog'
import { Checkbox } from '../../components/ui/checkbox'
import { Card, CardContent } from '../../components/ui/card'
import { apiGet, apiPost } from '../../utils/api'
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

type WorkspaceSettings = { agentWorktrees: boolean; featureBranches: boolean }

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
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [fileSearchOpen, setFileSearchOpen] = useState(false)
  const [fileRequest, setFileRequest] = useState<{ path: string; id: number } | null>(
    null,
  )
  const fileRequestId = useRef(0)
  const [npmScriptsOpen, setNpmScriptsOpen] = useState(false)
  const [savingSettings, setSavingSettings] = useState(false)
  const [settingsError, setSettingsError] = useState('')
  const { data: settings, mutate: mutateSettings } = useSWR<WorkspaceSettings>(
    '/api/workspace/settings',
    (path: string) => apiGet<WorkspaceSettings>({ path }),
  )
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
        featureId: workspaceFeatureId ?? null,
        onProjects: props.onProjects,
        onProject: props.onProject,
      }}
    />
  )
  const main = (
    <main className='flex h-full min-h-0 min-w-0 flex-col'>
      {settingsOpen ? (
        <div className='flex min-h-0 flex-1 flex-col gap-6 overflow-auto p-6'>
          <div>
            <Button variant='ghost' size='sm' onClick={() => setSettingsOpen(false)}>
              Back to workspace
            </Button>
            <h1 className='mt-4 text-3xl font-medium'>Workspace settings</h1>
            <p className='mt-2 text-sm text-muted-foreground'>
              Configure how new agents work in Main.
            </p>
          </div>
          <Card>
            <CardContent className='flex flex-col gap-4 p-4'>
              <div className='flex items-start gap-3'>
                <Checkbox
                  id='agent-worktrees'
                  checked={settings?.agentWorktrees ?? false}
                  disabled={!settings || savingSettings}
                  onCheckedChange={(checked) => {
                    setSavingSettings(true)
                    setSettingsError('')
                    void apiPost<WorkspaceSettings>({
                      path: '/api/workspace/settings',
                      body: { agentWorktrees: checked === true },
                    })
                      .then((result) => mutateSettings(result, false))
                      .catch((failure) =>
                        setSettingsError(
                          failure instanceof Error ? failure.message : String(failure),
                        ),
                      )
                      .finally(() => setSavingSettings(false))
                  }}
                />
                <div>
                  <label htmlFor='agent-worktrees' className='text-sm font-medium'>
                    Give standalone conversations their own worktree
                  </label>
                  <p className='mt-1 text-xs text-muted-foreground'>
                    Feature agents share their feature workspace. This setting applies to
                    new standalone conversations.
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>
          {settingsError ? (
            <p role='alert' className='text-sm text-destructive'>
              {settingsError}
            </p>
          ) : null}
        </div>
      ) : null}
      {(workspaces?.workspaces ?? [])
        .filter(
          (workspace) =>
            visitedWorkspaces.includes(workspace.id) || workspace.id === workspaceId,
        )
        .map((workspace) => {
          const active = workspace.id === workspaceId && !settingsOpen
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
  return (
    <div className='flex h-screen min-h-0 overflow-hidden bg-background text-foreground'>
      <DockableWorkspace
        storageKey='agent-center-workspace-sections-v1'
        className='min-h-0 min-w-0 flex-1'
        activePanel={props.featureRoute ? 'feature' : undefined}
        activePanelKey={
          props.featureRoute ? JSON.stringify(props.featureRoute) : undefined
        }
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
            initialWidth: 360,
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
            defaultPosition: { referencePanel: 'agents', direction: 'within' },
            inactive: true,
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
          {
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
            content: featureRoute ? (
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
            ) : (
              <p className='p-6 text-sm text-muted-foreground'>
                Select a feature to view its details.
              </p>
            ),
          },
          {
            id: 'terminal',
            title: (
              <span className='inline-flex items-center gap-2'>
                <TerminalIcon aria-hidden='true' className='size-4' />
                Terminal
              </span>
            ),
            label: 'Terminal',
            scrollable: false,
            content: <TerminalDock key={workspaceId} />,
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
          setSettingsOpen(false)
          window.dispatchEvent(
            new CustomEvent('workspace-show-panel', { detail: 'main' }),
          )
          setFileRequest({ path, id: ++fileRequestId.current })
        }}
      />
    </div>
  )
}
