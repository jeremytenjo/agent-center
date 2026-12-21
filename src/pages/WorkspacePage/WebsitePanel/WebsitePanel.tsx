import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { type IDockviewPanelHeaderProps, type IDockviewPanelProps } from 'dockview-react'
import { PlayIcon } from 'lucide-react'
import { NativePreview } from '../../../components/PreviewWorkspace/NativePreview'
import {
  PreviewScriptPicker,
  type PreviewScriptOption,
} from '../../../components/PreviewScriptPicker/PreviewScriptPicker'
import { Button } from '../../../components/ui/button'
import { ProjectPreviewEmpty } from './ProjectPreviewEmpty/ProjectPreviewEmpty'
import { useProjectConfigFileChange } from '../../../hooks/useProjectConfigFileChange/useProjectConfigFileChange'
import { PinStateIcon } from '../../../components/ui/PinStateIcon'
import { PanelTab } from '../../../components/PanelTab/DockPanelTab/DockPanelTab'
import { apiGet } from '../../../utils/api'
import { workspaceHasNpmScriptRun } from '../../../lib/npmScriptRuns'
import {
  getTerminalActivitySnapshot,
  subscribeTerminalActivity,
} from '../../../lib/terminalActivity'
import {
  moveMainPreviewPort,
  restartWorkspaceDevServer,
} from '../../../lib/workspaceServers'
import {
  PortConflictNotice,
  type PortConflict,
} from '../../../components/PortConflictNotice/PortConflictNotice'
import {
  MAIN_WORKSPACE_ID,
  useActiveWorkspaceId,
} from '../../../lib/workspaceScope/workspaceScope'
import { withAgentCenterParams } from '../../../lib/agentFeatureUrl'
import { requestPreviewTerminalRun } from '../../../lib/previewTerminalRun'
import {
  getPreviewTerminalOutputSnapshot,
  subscribePreviewTerminalOutput,
} from '../../../lib/previewTerminalOutput/previewTerminalOutput'
import {
  ProcessLogsCard,
  type ProcessLogStep,
} from '../../../components/ProcessLogsCard/ProcessLogsCard'
import { WebsiteToolbar } from '../WebsiteToolbar'
import { resolvePreviewScript, type PreviewStatus } from '../utils/previewScript'
import { probePreviewUrl } from '../utils/probePreviewUrl/probePreviewUrl'
import { NewTabFavorites } from './NewTabFavorites/NewTabFavorites'
import { PreviewCommandButton } from './PreviewCommandButton/PreviewCommandButton'
import { savePreviewScript } from '../../../lib/savePreviewScript/savePreviewScript'
import {
  MainPreviewFavoriteContext,
  WorkspaceIdentityContext,
  previewIdFor,
} from '../workspaceDockContext'
import { desktopBridge } from '../../../lib/host/host'

export type WebsiteParams = {
  url: string
  project?: boolean
  favicon?: string
  pinned?: boolean
  /** The selected worktree whose dev server is booting. */
  starting?: boolean
  /** Why the worktree's dev server is not serving, when it failed. */
  devMessage?: string
  workspaceId?: string
  workspaceName?: string
}
export function WebsiteTab(props: IDockviewPanelHeaderProps<WebsiteParams>) {
  const workspaceId = useContext(WorkspaceIdentityContext)
  const pinned = props.params.pinned === true
  const [favicon, setFavicon] = useState(props.params.favicon)
  useEffect(() => {
    setFavicon(props.params.favicon)
    const subscription = props.api.onDidParametersChange((params) =>
      setFavicon((params as WebsiteParams).favicon),
    )
    return () => subscription.dispose()
  }, [props.api, props.params.favicon])
  return (
    <PanelTab
      tab={props}
      className='max-w-72'
      icon={
        <>
          {pinned ? (
            <PinStateIcon
              pinned
              label='Pinned'
              className='size-3 shrink-0 text-muted-foreground'
            />
          ) : null}
          {favicon ? (
            <img
              src={favicon}
              alt=''
              className='size-4 shrink-0'
              onError={() => setFavicon(undefined)}
            />
          ) : null}
        </>
      }
      hideClose={props.params.project === true || pinned}
      onClose={() => {
        desktopBridge()?.removePreview(
          previewIdFor({ workspaceId, panelId: props.api.id }),
        )
        props.api.close()
      }}
    />
  )
}

export function WebsitePanel(props: IDockviewPanelProps<WebsiteParams>) {
  const workspaceId = useContext(WorkspaceIdentityContext)
  const activeWorkspaceId = useActiveWorkspaceId()
  const mainFavorite = useContext(MainPreviewFavoriteContext)
  const initialUrl = useRef(props.params.url)
  const workspaceKey = props.params.workspaceId ?? 'main'
  const activities = useSyncExternalStore(
    subscribeTerminalActivity,
    getTerminalActivitySnapshot,
    getTerminalActivitySnapshot,
  )
  const [previewScript, setPreviewScript] = useState('')
  const [previewCommand, setPreviewCommand] = useState('')
  const [previewSetupError, setPreviewSetupError] = useState<string | null>(null)
  const [previewConfigured, setPreviewConfigured] = useState<boolean | null>(null)
  const [projectScripts, setProjectScripts] = useState<PreviewScriptOption[]>([])
  // Set when picking a package.json script fixes the setup error in place.
  const [previewScriptFix, setPreviewScriptFix] = useState<{
    scripts: PreviewScriptOption[]
    current: string | null
  } | null>(null)
  const devRunning =
    workspaceHasNpmScriptRun(workspaceKey) ||
    activities.some(
      (activity) => activity.workspaceId === workspaceKey && activity.longRunning,
    )
  const devStarting = props.params.starting === true
  const [manualPreviewStarting, setManualPreviewStarting] = useState(false)
  const manualPreviewPending = useRef(false)
  const [previewStartError, setPreviewStartError] = useState<string | null>(null)
  const previewBooting = (devStarting || manualPreviewStarting) && !previewStartError
  const previewOutput = useSyncExternalStore(
    subscribePreviewTerminalOutput,
    getPreviewTerminalOutputSnapshot,
    getPreviewTerminalOutputSnapshot,
  )
  const bootLines = previewOutput[workspaceKey] ?? []
  const workspaceName = props.params.workspaceName ?? props.api.title
  const [visible, setVisible] = useState(props.api.isVisible)
  const [status, setStatus] = useState<PreviewStatus>(
    props.params.project ? 'checking' : 'running',
  )
  const [attempt, setAttempt] = useState(0)
  const recheckConfig = () => {
    if (props.params.project && workspaceId === MAIN_WORKSPACE_ID)
      setAttempt((value) => value + 1)
  }
  useProjectConfigFileChange('package.json', recheckConfig)
  useProjectConfigFileChange('agent-center.config.ts', recheckConfig)
  const checkedKey = useRef<string | null>(null)
  useEffect(() => {
    if (
      !props.params.project ||
      workspaceId !== MAIN_WORKSPACE_ID ||
      activeWorkspaceId !== workspaceId
    )
      return
    let cancelled = false
    void Promise.all([
      apiGet<{
        config: {
          preview: {
            script: string | null
            npmScript: string | null
            command: string | null
            args: string[] | null
          }
        }
        diagnostics: { message?: string }[]
      }>({ path: '/api/project/config?workspace=main' }),
      apiGet<{ hasPackageJson?: boolean; scripts: PreviewScriptOption[] }>({
        path: '/api/project/npm-scripts?workspace=main',
      }),
    ])
      .then(([config, scripts]) => {
        if (cancelled) return
        setPreviewScriptFix(null)
        setProjectScripts(scripts.scripts)
        if (config.diagnostics.length > 0) {
          setPreviewConfigured(true)
          setPreviewSetupError(
            config.diagnostics[0]?.message ??
              'Fix agent-center.config.ts in Project settings before starting the preview.',
          )
          setPreviewScript('')
          setPreviewCommand('')
          return
        }
        const preview = config.config?.preview
        const configured = preview?.npmScript ?? preview?.script ?? null
        setPreviewConfigured(
          Boolean(configured || preview?.command || scripts.scripts.length),
        )
        const resolved = resolvePreviewScript({
          configured,
          customCommand: preview?.command ?? null,
          args: preview?.args ?? null,
          port: new URL(props.params.url).port,
          scripts: scripts.scripts.map((item) => item.name),
          hasPackageJson: scripts.hasPackageJson ?? true,
        })
        if (resolved.error) {
          setPreviewSetupError(resolved.error)
          if (resolved.fix === 'npm-script' && scripts.scripts.length > 0)
            setPreviewScriptFix({ scripts: scripts.scripts, current: configured })
          setPreviewScript('')
          setPreviewCommand('')
          return
        }
        setPreviewSetupError(null)
        setPreviewScript(resolved.script ?? '')
        setPreviewCommand(resolved.command ?? '')
      })
      .catch(() => {
        if (!cancelled) {
          setPreviewConfigured(true)
          setPreviewScriptFix(null)
          setPreviewSetupError('Could not load project configuration.')
          setPreviewScript('')
          setPreviewCommand('')
        }
      })
    return () => {
      cancelled = true
    }
  }, [props.params.project, props.params.url, workspaceId, activeWorkspaceId, attempt])
  useEffect(() => {
    const subscription = props.api.onDidVisibilityChange((event) =>
      setVisible(event.isVisible),
    )
    return () => subscription.dispose()
  }, [props.api])
  useEffect(() => {
    const bridge = desktopBridge()
    if (!bridge?.onPreviewState || props.params.project) return
    const previewId = previewIdFor({ workspaceId, panelId: props.api.id })
    return bridge.onPreviewState((next) => {
      if (next.id !== previewId) return
      const params = (props.api.getParameters() ?? {}) as WebsiteParams
      if (params.url === next.url) return
      props.api.updateParameters({ ...params, url: next.url })
    })
  }, [props.api, props.params.project, workspaceId])
  // Another project may already serve this address; check before showing it.
  const [conflict, setConflict] = useState<PortConflict | null>(null)
  const [openedAnyway, setOpenedAnyway] = useState<string | null>(null)
  const checksOwner = Boolean(props.params.project) && workspaceId === MAIN_WORKSPACE_ID
  useEffect(() => {
    if (!props.params.project || !props.params.url) return
    const controller = new AbortController()
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    // Only a new address or an explicit retry hides the current result. The
    // dev-running and booting flags change while the server starts, and
    // resetting on them flashes "Checking" over the start screen.
    const key = `${props.params.url}#${attempt}`
    if (checkedKey.current !== key) {
      checkedKey.current = key
      setStatus('checking')
      setConflict(null)
    }
    const check = (): void => {
      void probePreviewUrl({
        url: props.params.url,
        checksOwner,
        signal: controller.signal,
      })
        .then((result) => {
          if (disposed) return
          if (result.running) {
            setConflict(result.conflict)
            setStatus('running')
            return
          }
          setConflict(null)
          setStatus('unavailable')
          // A booting dev server and a freshly started npm script both need a
          // moment before the port answers.
          if (previewBooting || devRunning) timer = setTimeout(check, 1500)
        })
        .catch(() => {
          if (disposed) return
          setConflict(null)
          setStatus('unavailable')
          if (previewBooting || devRunning) timer = setTimeout(check, 1500)
        })
    }
    check()
    return () => {
      disposed = true
      controller.abort()
      if (timer) clearTimeout(timer)
    }
  }, [
    props.params.project,
    props.params.url,
    checksOwner,
    previewBooting,
    devRunning,
    attempt,
  ])
  useEffect(() => {
    if (status !== 'running') return
    manualPreviewPending.current = false
    setManualPreviewStarting(false)
    setPreviewStartError(null)
  }, [status])
  useEffect(() => {
    // Restored terminals can report errors even when no dev command was requested.
    const onResult = (event: Event) => {
      if (!manualPreviewPending.current) return
      const detail = (
        event as CustomEvent<{
          workspaceId?: string
          success?: boolean
          message?: string
        }>
      ).detail
      if (detail?.workspaceId !== workspaceKey || detail.success === true) return
      manualPreviewPending.current = false
      setManualPreviewStarting(false)
      setPreviewStartError(
        typeof detail.message === 'string' && detail.message
          ? detail.message
          : 'The dev command failed.',
      )
    }
    window.addEventListener('workspace-preview-dev-result', onResult)
    return () => window.removeEventListener('workspace-preview-dev-result', onResult)
  }, [workspaceKey])
  useEffect(() => {
    if (!manualPreviewStarting || status === 'running') return
    const timer = window.setTimeout(() => {
      manualPreviewPending.current = false
      setManualPreviewStarting(false)
      setPreviewStartError(
        'Timed out waiting for the development server. Open the terminal tab to inspect the output.',
      )
    }, 120_000)
    return () => window.clearTimeout(timer)
  }, [manualPreviewStarting, status])
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    const refresh = (event: Event) => {
      if (
        (event as CustomEvent<string>).detail !==
        previewIdFor({ workspaceId, panelId: props.api.id })
      )
        return
      if (status !== 'running') {
        setAttempt((value) => value + 1)
        return
      }
      desktopBridge()?.reloadPreview(previewIdFor({ workspaceId, panelId: props.api.id }))
      if (!desktopBridge() && frame.current) {
        // Reassigning the same URL reloads a cross-origin frame.
        const src = frame.current.src
        frame.current.src = src
      }
    }
    window.addEventListener('workspace-refresh-preview', refresh)
    return () => window.removeEventListener('workspace-refresh-preview', refresh)
  }, [props.api.id, status, workspaceId])
  const previewUrl = props.params.url
  const checkSteps = (): ProcessLogStep[] => {
    const isMain = workspaceId === MAIN_WORKSPACE_ID
    const steps: ProcessLogStep[] = []
    if (isMain)
      steps.push(
        previewCommand
          ? {
              id: 'config',
              text: `Preview command: ${previewCommand}`,
              state: 'done',
            }
          : previewSetupError
            ? { id: 'config', text: previewSetupError, state: 'failed' }
            : {
                id: 'config',
                text: 'Reading project config…',
                state: 'running',
              },
      )
    steps.push({
      id: 'dev',
      text: devRunning
        ? 'Dev server process is running in the terminal'
        : 'No dev server process running yet',
      state: 'info',
    })
    steps.push({
      id: 'probe',
      text: `Waiting for ${previewUrl} to answer…`,
      state: 'running',
    })
    return steps
  }
  const restartPreview = (): void => {
    const isWorktree = Boolean(workspaceId && workspaceId !== MAIN_WORKSPACE_ID)
    if (isWorktree) {
      if (workspaceId) void restartWorkspaceDevServer(workspaceId).catch(() => undefined)
      setAttempt((value) => value + 1)
      return
    }
    if (!previewSetupError && previewCommand) {
      runPreviewCommand({ script: previewScript, command: previewCommand })
      return
    }
    manualPreviewPending.current = false
    setManualPreviewStarting(false)
    setPreviewStartError(null)
    setAttempt((value) => value + 1)
  }
  // The preview terminal stops whatever runs there before starting this one.
  const runPreviewCommand = (run: {
    script: string
    command: string
    replaceScript?: string
  }): void => {
    setPreviewStartError(null)
    manualPreviewPending.current = true
    setManualPreviewStarting(true)
    requestPreviewTerminalRun({
      workspaceId: MAIN_WORKSPACE_ID,
      title: run.command,
      ...run,
    })
    setAttempt((value) => value + 1)
  }
  const runSelectedScript = (script: string): void => {
    const { command } = resolvePreviewScript({
      configured: script,
      customCommand: null,
      args: null,
      port: '',
      scripts: [script],
    })
    if (!command) return
    setPreviewScript(script)
    setPreviewCommand(command)
    setPreviewSetupError(null)
    setPreviewScriptFix(null)
    runPreviewCommand({ script, command, replaceScript: previewScript })
  }
  const isMainPreview = workspaceId === MAIN_WORKSPACE_ID && props.params.project === true
  const commandButton = (mode: 'run' | 'restart') => (
    <PreviewCommandButton
      scripts={isMainPreview ? projectScripts : []}
      current={previewScript}
      command={previewCommand}
      mode={mode}
      onRun={restartPreview}
      onRunScript={async (script) => {
        if (script !== previewScript) await savePreviewScript({ script })
        runSelectedScript(script)
      }}
    />
  )
  if (previewBooting && status !== 'running') {
    return (
      <div className='flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground'>
        <p className='text-balance'>Starting the {workspaceName} development server…</p>
        <ProcessLogsCard
          label='Development server output'
          steps={[
            {
              id: 'run',
              text: previewCommand
                ? `Running ${previewCommand}`
                : 'Running the dev command',
              state: 'running',
            },
          ]}
          output={bootLines}
          actions={commandButton('restart')}
        />
      </div>
    )
  }
  if (status !== 'running') {
    const workspaceId = props.params.workspaceId
    const isWorktree = Boolean(workspaceId && workspaceId !== MAIN_WORKSPACE_ID)
    if (
      !isWorktree &&
      (previewConfigured === false || (previewScriptFix && !previewScriptFix.current))
    )
      return (
        <ProjectPreviewEmpty
          scripts={previewScriptFix?.scripts}
          onSaved={runSelectedScript}
        />
      )
    return (
      <div className='flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground'>
        {status === 'checking' || (!isWorktree && previewConfigured === null) ? (
          <>
            <p>Checking project preview…</p>
            <ProcessLogsCard
              label='Preview check progress'
              steps={checkSteps()}
              output={bootLines}
              actions={commandButton('restart')}
            />
          </>
        ) : (
          <>
            <p>
              {!isWorktree &&
              previewCommand &&
              !previewSetupError &&
              !previewStartError &&
              !devRunning
                ? 'Dev server not running'
                : `Project preview is unavailable at ${props.params.url}.`}
            </p>
            <ProcessLogsCard
              label='Development server status'
              steps={[
                ...(props.params.devMessage
                  ? [
                      {
                        id: 'dev-message',
                        text: props.params.devMessage,
                        state: 'failed' as const,
                      },
                    ]
                  : []),
                ...(!isWorktree && previewSetupError
                  ? [
                      {
                        id: 'setup-error',
                        text: previewSetupError,
                        state: 'failed' as const,
                      },
                    ]
                  : []),
                ...(!isWorktree && previewStartError
                  ? [
                      {
                        id: 'start-error',
                        text: previewCommand
                          ? `${previewCommand} failed`
                          : 'Dev server failed to start',
                        state: 'failed' as const,
                      },
                    ]
                  : []),
              ]}
              output={
                !isWorktree && previewStartError
                  ? previewStartError.split('\n').filter((line) => line.length > 0)
                  : []
              }
              hint={
                isWorktree
                  ? 'The dev server for this worktree is not serving yet.'
                  : previewSetupError && previewScriptFix
                    ? 'Choose the package.json script that starts the dev server.'
                    : previewSetupError
                      ? 'Update the preview script in Project settings, then retry.'
                      : previewCommand
                        ? `Run ${previewCommand} to open the preview.`
                        : 'Run the project’s development server to open the preview.'
              }
              actions={
                <>
                  {!isWorktree && previewSetupError && previewScriptFix ? (
                    <PreviewScriptPicker
                      scripts={previewScriptFix.scripts}
                      current={previewScriptFix.current}
                      onSaved={runSelectedScript}
                    />
                  ) : null}
                  {!isWorktree && previewSetupError ? (
                    <Button
                      size='sm'
                      variant={previewScriptFix ? 'outline' : 'default'}
                      onClick={() => {
                        window.location.hash = withAgentCenterParams(
                          '#/agent-center/settings/config',
                        )
                        window.dispatchEvent(
                          new CustomEvent('workspace-show-panel', { detail: 'settings' }),
                        )
                      }}
                    >
                      Open project settings
                    </Button>
                  ) : null}
                  {isWorktree ? (
                    <Button size='sm' onClick={restartPreview}>
                      <PlayIcon />
                      Restart dev server
                    </Button>
                  ) : null}
                  {!isWorktree && !previewSetupError && previewCommand ? (
                    commandButton('run')
                  ) : previewSetupError && previewScriptFix ? null : (
                    <Button variant='outline' size='sm' onClick={restartPreview}>
                      Retry
                    </Button>
                  )}
                </>
              }
            />
          </>
        )}
      </div>
    )
  }
  if (conflict && openedAnyway !== props.params.url) {
    return (
      <PortConflictNotice
        conflict={conflict}
        onMove={async (port) => {
          await moveMainPreviewPort(port)
          setConflict(null)
        }}
        onOpenAnyway={() => setOpenedAnyway(props.params.url)}
        onRetry={() => setAttempt((value) => value + 1)}
      />
    )
  }
  const previewId = previewIdFor({ workspaceId, panelId: props.api.id })
  return (
    <div className='flex size-full min-h-0 flex-col'>
      {desktopBridge() ? (
        <WebsiteToolbar
          previewId={previewId}
          initialUrl={props.params.url}
          mainFavoriteUrl={mainFavorite?.url}
        />
      ) : null}
      <div className='flex min-h-0 flex-1'>
        {desktopBridge() && props.params.url === 'about:blank' ? (
          <NewTabFavorites previewId={previewId} />
        ) : null}
        {desktopBridge() ? (
          <div
            className={
              props.params.url === 'about:blank'
                ? 'hidden'
                : 'flex min-h-0 min-w-0 flex-1'
            }
          >
            <NativePreview
              id={previewId}
              url={props.params.project ? props.params.url : initialUrl.current}
              visible={visible && props.params.url !== 'about:blank'}
              retainOnUnmount
              onMetadata={({ title, favicon }) => {
                if (title?.trim() && title !== 'about:blank' && !props.params.project)
                  props.api.setTitle(title.trim())
                if (favicon !== undefined) {
                  try {
                    const icon = new URL(favicon)
                    if (!['http:', 'https:', 'data:'].includes(icon.protocol)) return
                    props.api.updateParameters({
                      ...props.api.getParameters(),
                      favicon: icon.href,
                    })
                  } catch {
                    props.api.updateParameters({
                      ...props.api.getParameters(),
                      favicon: undefined,
                    })
                  }
                }
              }}
            />
          </div>
        ) : (
          <iframe
            ref={frame}
            title={props.api.title}
            src={props.params.url}
            className='size-full border-0'
            onLoad={(event) => {
              try {
                const document = event.currentTarget.contentDocument
                if (!document) return
                if (document.title.trim() && !props.params.project)
                  props.api.setTitle(document.title.trim())
                const icon = document.querySelector<HTMLLinkElement>('link[rel~="icon"]')
                props.api.updateParameters({
                  ...props.api.getParameters(),
                  favicon: icon?.href ?? new URL('/favicon.ico', props.params.url).href,
                })
              } catch {
                // Cross-origin frames do not expose their page metadata.
              }
            }}
          />
        )}
      </div>
    </div>
  )
}
