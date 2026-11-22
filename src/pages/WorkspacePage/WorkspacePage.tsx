import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import {
  BotIcon,
  CodeIcon,
  GlobeIcon,
  FolderIcon,
  ListChecksIcon,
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
import { startWorkspaceDevServer, useWorkspaces } from '../../lib/workspaceServers'
import { useActiveWorkspaceId } from '../../lib/workspaceScope/workspaceScope'

type WorkspaceSettings = { agentWorktrees: boolean; featureBranches: boolean }

export function WorkspacePage(props: {
  mainAppUrl: string
  onProjects: () => void
  onProject: () => void
  onCreateFeature: () => void
}) {
  const workspaceId = useActiveWorkspaceId()
  const { data: workspaces } = useWorkspaces()
  const activeWorkspace = workspaces?.workspaces.find((workspace) =>
    workspaceId === 'main' ? workspace.main : workspace.id === workspaceId,
  )
  const dev = activeWorkspace && !activeWorkspace.main ? activeWorkspace.dev : null
  // Main is served by the project's own development server; a worktree needs
  // the dev process Agent Center boots for it.
  const previewUrl = activeWorkspace?.main
    ? (workspaces?.baseUrl ?? props.mainAppUrl)
    : (dev?.url ?? '')
  const [devError, setDevError] = useState<string | null>(null)
  const previewStarting =
    Boolean(activeWorkspace && !activeWorkspace.main) && !dev && !devError
  const previewMessage = dev?.message ?? devError ?? undefined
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
        onProjects: props.onProjects,
        onProject: props.onProject,
        onSettings: () => setSettingsOpen(true),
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
                  id='feature-branches'
                  checked={settings?.featureBranches ?? true}
                  disabled={!settings || savingSettings}
                  onCheckedChange={(checked) => {
                    setSavingSettings(true)
                    setSettingsError('')
                    void apiPost<WorkspaceSettings>({
                      path: '/api/workspace/settings',
                      body: { featureBranches: checked === true },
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
                  <label htmlFor='feature-branches' className='text-sm font-medium'>
                    Give every feature its own branch
                  </label>
                  <p className='mt-1 text-xs text-muted-foreground'>
                    On by default: creating a feature cuts{' '}
                    <code className='text-xs'>fm/&lt;feature&gt;/feature</code> in a
                    checkout under{' '}
                    <code className='text-xs'>.feature-manager/worktrees</code>. Its
                    agents work there together.
                  </p>
                </div>
              </div>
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
                    Give each agent its own worktree
                  </label>
                  <p className='mt-1 text-xs text-muted-foreground'>
                    Off by default, so agents share the feature branch. Turn it on to
                    branch every agent off the feature instead. Changes apply to new agent
                    runs.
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
      ) : (
        <WorkspaceDock
          projectName={activeWorkspace?.name ?? workspaces?.name ?? 'Project preview'}
          projectUrl={previewUrl || props.mainAppUrl}
          projectFavicon={projectFavicon}
          workspaceId={activeWorkspace?.id}
          workspaceName={activeWorkspace?.name}
          projectStarting={previewStarting}
          projectMessage={previewMessage}
          fileRequest={fileRequest}
          onFileRequestHandled={(id) =>
            setFileRequest((current) => (current?.id === id ? null : current))
          }
        />
      )}
    </main>
  )
  return (
    <div className='flex h-screen min-h-0 overflow-hidden bg-background text-foreground'>
      <DockableWorkspace
        key={workspaceId}
        storageKey='agent-center-workspace-sections-v1'
        className='min-h-0 min-w-0 flex-1'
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
            content: <FilesPanel />,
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
            id: 'terminal',
            title: (
              <span className='inline-flex items-center gap-2'>
                <TerminalIcon aria-hidden='true' className='size-4' />
                Terminal
              </span>
            ),
            label: 'Terminal',
            content: <TerminalDock />,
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
            content: <SourceControlPanel inline open onOpenChange={() => {}} />,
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
            content: <WorkspaceNpmScripts />,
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
