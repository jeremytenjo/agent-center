import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  DockviewDefaultTab,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from 'dockview-react'
import { GlobeIcon, PlayIcon, RotateCwIcon, XIcon } from 'lucide-react'
import { NativePreview } from '../../../components/PreviewWorkspace/NativePreview'
import {
  PreviewScriptPicker,
  type PreviewScriptOption,
} from '../../../components/PreviewScriptPicker/PreviewScriptPicker'
import { Button } from '../../../components/ui/button'
import { PinStateIcon } from '../../../components/ui/PinStateIcon'
import { apiGet } from '../../../utils/api'
import {
  getNpmScriptRunsSnapshot,
  subscribeNpmScriptRuns,
  workspaceHasNpmScriptRun,
} from '../../../lib/npmScriptRuns'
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
import { cn } from '../../../lib/utils'
import {
  ProcessLogsCard,
  type ProcessLogStep,
} from '../../../components/ProcessLogsCard/ProcessLogsCard'
import { WebsiteToolbar } from '../WebsiteToolbar'
import {
  getBrowserFavoritesSnapshot,
  loadBrowserFavorites,
  setBrowserFavorite,
  subscribeBrowserFavorites,
} from '../../../lib/browserFavorites'
import {
  getBrowserHistorySnapshot,
  loadBrowserHistory,
  safeFavicon,
  subscribeBrowserHistory,
} from '../../../lib/browserHistory'
import {
  resolvePreviewScript,
  shouldStartPreview,
  type PreviewStatus,
} from '../utils/previewScript'
import { includeMainPreviewFavorite } from '../utils/mainPreviewFavorite'
import {
  MainPreviewFavoriteContext,
  WorkspaceIdentityContext,
  previewIdFor,
} from '../workspaceDockContext'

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
export function FavoriteFavicon(props: {
  url: string
  favicon?: string
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  const source = safeFavicon(props.favicon) ?? new URL('/favicon.ico', props.url).href
  useEffect(() => setFailed(false), [source])
  const className = cn('shrink-0', props.className ?? 'size-4')
  if (failed) return <GlobeIcon className={className} />
  return (
    <img
      src={source}
      alt=''
      className={cn(className, 'object-contain')}
      onError={() => setFailed(true)}
    />
  )
}

export function NewTabFavorites(props: { previewId: string }) {
  const mainFavorite = useContext(MainPreviewFavoriteContext)
  const favorites = useSyncExternalStore(
    subscribeBrowserFavorites,
    getBrowserFavoritesSnapshot,
    getBrowserFavoritesSnapshot,
  )
  const history = useSyncExternalStore(
    subscribeBrowserHistory,
    getBrowserHistorySnapshot,
    getBrowserHistorySnapshot,
  )
  const [error, setError] = useState('')
  const visibleFavorites = includeMainPreviewFavorite({
    favorites,
    main: mainFavorite,
    history,
  }).favorites
  useEffect(() => {
    void loadBrowserFavorites()
    void loadBrowserHistory()
  }, [])
  return (
    <div className='flex min-h-0 min-w-0 flex-1 flex-col items-center overflow-auto p-8'>
      <div className='flex w-full max-w-4xl flex-col gap-4'>
        <h2 className='text-sm font-medium text-muted-foreground'>Favorites</h2>
        {visibleFavorites.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            Add a website to favorites to see it here.
          </p>
        ) : null}
        <ul className='grid grid-cols-[repeat(auto-fill,minmax(0,11rem))] justify-center gap-x-5 gap-y-6'>
          {visibleFavorites.map((entry) => (
            <li
              key={entry.url}
              className='group relative flex min-w-0 flex-col items-center'
            >
              <div className='relative w-full'>
                <button
                  type='button'
                  title={`${entry.title} — ${entry.url}`}
                  onClick={() => {
                    setError('')
                    void window.agentCenterDesktop
                      ?.navigatePreview(props.previewId, entry.url)
                      .catch((failure: unknown) =>
                        setError(
                          failure instanceof Error ? failure.message : String(failure),
                        ),
                      )
                  }}
                  className='flex aspect-square w-full items-center justify-center rounded-2xl border border-border bg-card p-5 transition-colors hover:border-foreground/20 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none'
                >
                  <FavoriteFavicon
                    url={entry.url}
                    favicon={entry.favicon}
                    className='size-20'
                  />
                  <span className='sr-only'>Open {entry.title}</span>
                </button>
                {entry.url === mainFavorite?.url ? null : (
                  <Button
                    variant='ghost'
                    size='icon-xs'
                    className='absolute top-1.5 right-1.5 bg-background/80 opacity-100 backdrop-blur transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100'
                    aria-label={`Remove ${entry.title} from favorites`}
                    title='Remove from favorites'
                    onClick={() => {
                      setError('')
                      void setBrowserFavorite({ entry, favorite: false }).catch(
                        (failure: unknown) =>
                          setError(
                            failure instanceof Error ? failure.message : String(failure),
                          ),
                      )
                    }}
                  >
                    <XIcon />
                  </Button>
                )}
              </div>
              <span className='mt-2 w-full truncate px-1 text-center text-xs text-muted-foreground'>
                {entry.title}
              </span>
            </li>
          ))}
        </ul>
        {error ? (
          <p role='alert' className='text-sm text-destructive'>
            {error}
          </p>
        ) : null}
      </div>
    </div>
  )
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
    <div className='flex h-full max-w-72 items-center gap-2 [&_.dv-default-tab]:min-w-0 [&_.dv-default-tab-action]:shrink-0 [&_.dv-default-tab-content]:min-w-0 [&_.dv-default-tab-content]:truncate'>
      {pinned ? (
        <PinStateIcon
          pinned
          label='Pinned'
          className='ml-1 size-3 shrink-0 text-muted-foreground'
        />
      ) : null}
      {favicon ? (
        <img
          src={favicon}
          alt=''
          className={pinned ? 'size-4 shrink-0' : 'ml-1 size-4 shrink-0'}
          onError={() => setFavicon(undefined)}
        />
      ) : null}
      <DockviewDefaultTab
        api={props.api}
        containerApi={props.containerApi}
        params={props.params}
        tabLocation={props.tabLocation}
        hideClose={props.params.project === true || pinned}
        closeActionOverride={() => {
          window.agentCenterDesktop?.removePreview(
            previewIdFor({ workspaceId, panelId: props.api.id }),
          )
          props.api.close()
        }}
      />
    </div>
  )
}

export function WebsitePanel(props: IDockviewPanelProps<WebsiteParams>) {
  const workspaceId = useContext(WorkspaceIdentityContext)
  const activeWorkspaceId = useActiveWorkspaceId()
  const mainFavorite = useContext(MainPreviewFavoriteContext)
  const initialUrl = useRef(props.params.url)
  const workspaceKey = props.params.workspaceId ?? 'main'
  const runs = useSyncExternalStore(
    subscribeNpmScriptRuns,
    getNpmScriptRunsSnapshot,
    getNpmScriptRunsSnapshot,
  )
  const activities = useSyncExternalStore(
    subscribeTerminalActivity,
    getTerminalActivitySnapshot,
    getTerminalActivitySnapshot,
  )
  const [previewScript, setPreviewScript] = useState('')
  const [previewCommand, setPreviewCommand] = useState('')
  const [previewSetupError, setPreviewSetupError] = useState<string | null>(null)
  // Set when picking a package.json script fixes the setup error in place.
  const [previewScriptFix, setPreviewScriptFix] = useState<{
    scripts: PreviewScriptOption[]
    current: string | null
  } | null>(null)
  const autoStartRequested = useRef(false)
  const devRunning =
    workspaceHasNpmScriptRun(workspaceKey) ||
    activities.some(
      (activity) => activity.workspaceId === workspaceKey && activity.longRunning,
    )
  const devStarting = props.params.starting === true
  const [manualPreviewStarting, setManualPreviewStarting] = useState(false)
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
        if (config.diagnostics.length > 0) {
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
    if (
      !props.params.project ||
      workspaceId !== MAIN_WORKSPACE_ID ||
      activeWorkspaceId !== workspaceId ||
      previewSetupError ||
      !previewCommand ||
      !previewScript ||
      !shouldStartPreview({ status, devRunning }) ||
      autoStartRequested.current
    )
      return
    autoStartRequested.current = true
    setPreviewStartError(null)
    setManualPreviewStarting(true)
    requestPreviewTerminalRun({
      workspaceId,
      title: previewCommand,
      command: previewCommand,
      script: previewScript,
    })
  }, [
    previewSetupError,
    previewCommand,
    previewScript,
    props.params.project,
    workspaceId,
    activeWorkspaceId,
    devRunning,
    status,
  ])
  useEffect(() => {
    const subscription = props.api.onDidVisibilityChange((event) =>
      setVisible(event.isVisible),
    )
    return () => subscription.dispose()
  }, [props.api])
  useEffect(() => {
    const bridge = window.agentCenterDesktop
    if (!bridge?.onPreviewState || props.params.project) return
    const previewId = previewIdFor({ workspaceId, panelId: props.api.id })
    return bridge.onPreviewState((next) => {
      if (next.id !== previewId) return
      const params = (props.api.getParameters() ?? {}) as WebsiteParams
      if (params.url === next.url) return
      props.api.updateParameters({ ...params, url: next.url })
    })
  }, [props.api, props.params.project, workspaceId])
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
    }
    const check = (): void => {
      void fetch(props.params.url, { mode: 'no-cors', signal: controller.signal })
        .then(() => {
          if (!disposed) setStatus('running')
        })
        .catch(() => {
          if (disposed) return
          setStatus('unavailable')
          // A booting dev server and a freshly started npm script both need a
          // moment before the port answers.
          if (previewBooting || devRunning) timer = setTimeout(check, 1500)
        })
    }
    check()
    return () => {
      disposed = true
      controller.abort()
      if (timer) clearTimeout(timer)
    }
  }, [props.params.project, props.params.url, previewBooting, devRunning, attempt])
  useEffect(() => {
    if (status !== 'running') return
    // Auto start is for opening a project whose server is down. Once the
    // preview has served, a stopped server stays stopped until the person
    // runs the dev command or retries.
    autoStartRequested.current = true
    setManualPreviewStarting(false)
    setPreviewStartError(null)
  }, [status])
  useEffect(() => {
    const onResult = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          workspaceId?: string
          success?: boolean
          message?: string
        }>
      ).detail
      if (detail?.workspaceId !== workspaceKey || detail.success === true) return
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
      setManualPreviewStarting(false)
      setPreviewStartError(
        'Timed out waiting for the development server. Open the terminal tab to inspect the output.',
      )
    }, 120_000)
    return () => window.clearTimeout(timer)
  }, [manualPreviewStarting, status])
  // Another project may already serve this address; check before showing it.
  const [conflict, setConflict] = useState<PortConflict | null>(null)
  const [openedAnyway, setOpenedAnyway] = useState<string | null>(null)
  const checksOwner = Boolean(props.params.project) && workspaceId === MAIN_WORKSPACE_ID
  const [ownerChecked, setOwnerChecked] = useState<string | null>(null)
  useEffect(() => {
    setConflict(null)
    if (!checksOwner || status !== 'running') return
    let disposed = false
    void apiGet<{
      port: number
      owner: PortConflict['owner'] | null
      sameProject: boolean
      freePort: number | null
    }>({
      path: `/api/project/preview-port?url=${encodeURIComponent(props.params.url)}`,
    })
      .then((result) => {
        if (disposed || !result.owner || result.sameProject) return
        setConflict({ port: result.port, owner: result.owner, freePort: result.freePort })
      })
      // Without an answer, show the preview as before.
      .catch(() => undefined)
      .finally(() => {
        if (!disposed) setOwnerChecked(props.params.url)
      })
    return () => {
      disposed = true
    }
  }, [checksOwner, props.params.url, status, attempt])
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
      if (window.agentCenterDesktop)
        window.agentCenterDesktop.reloadPreview(
          previewIdFor({ workspaceId, panelId: props.api.id }),
        )
      else if (frame.current) frame.current.src = frame.current.src
    }
    window.addEventListener('workspace-refresh-preview', refresh)
    return () => window.removeEventListener('workspace-refresh-preview', refresh)
  }, [props.api.id, status, workspaceId])
  const previewUrl = props.params.url
  const checkSteps = (check: { checkingOwner: boolean }): ProcessLogStep[] => {
    const isMain = workspaceId === MAIN_WORKSPACE_ID
    const port = (() => {
      try {
        return new URL(previewUrl).port
      } catch {
        return ''
      }
    })()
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
    steps.push(
      check.checkingOwner
        ? { id: 'probe', text: `${previewUrl} answered`, state: 'done' }
        : {
            id: 'probe',
            text: `Waiting for ${previewUrl} to answer…`,
            state: 'running',
          },
    )
    if (check.checkingOwner)
      steps.push({
        id: 'owner',
        text: `Checking which project serves port ${port || 'this port'}…`,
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
      autoStartRequested.current = true
      setPreviewStartError(null)
      setManualPreviewStarting(true)
      requestPreviewTerminalRun({
        workspaceId: MAIN_WORKSPACE_ID,
        title: previewCommand,
        command: previewCommand,
        script: previewScript,
      })
      setAttempt((value) => value + 1)
      return
    }
    autoStartRequested.current = false
    setManualPreviewStarting(false)
    setPreviewStartError(null)
    setAttempt((value) => value + 1)
  }
  const restartButton = (
    <Button variant='outline' size='sm' onClick={restartPreview}>
      <RotateCwIcon data-icon='inline-start' />
      Restart
    </Button>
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
          actions={restartButton}
        />
      </div>
    )
  }
  if (status !== 'running') {
    const workspaceId = props.params.workspaceId
    const isWorktree = Boolean(workspaceId && workspaceId !== MAIN_WORKSPACE_ID)
    return (
      <div className='flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground'>
        {status === 'checking' ? (
          <>
            <p>Checking project preview…</p>
            <ProcessLogsCard
              label='Preview check progress'
              steps={checkSteps({ checkingOwner: false })}
              output={bootLines}
              actions={restartButton}
            />
          </>
        ) : (
          <>
            <p>Project preview is unavailable at {props.params.url}.</p>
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
                      : 'Run the project’s development server to open the preview.'
              }
              actions={
                <>
                  {!isWorktree && previewSetupError && previewScriptFix ? (
                    <PreviewScriptPicker
                      scripts={previewScriptFix.scripts}
                      current={previewScriptFix.current}
                      onSaved={() => {
                        // Reload the config; the auto-start effect then runs the script.
                        autoStartRequested.current = false
                        setManualPreviewStarting(false)
                        setPreviewStartError(null)
                        setAttempt((value) => value + 1)
                      }}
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
                    <Button
                      size='sm'
                      onClick={() => {
                        if (workspaceId)
                          void restartWorkspaceDevServer(workspaceId).catch(
                            () => undefined,
                          )
                        setAttempt((value) => value + 1)
                      }}
                    >
                      <PlayIcon />
                      Restart dev server
                    </Button>
                  ) : null}
                  {!isWorktree && !previewSetupError && previewCommand ? (
                    <Button
                      size='sm'
                      onClick={() => {
                        // Same path as the automatic start: it replaces the earlier
                        // preview terminal, so a stopped or stale dev server never
                        // holds the port or swallows the command.
                        autoStartRequested.current = true
                        setPreviewStartError(null)
                        setManualPreviewStarting(true)
                        requestPreviewTerminalRun({
                          workspaceId: MAIN_WORKSPACE_ID,
                          title: previewCommand,
                          command: previewCommand,
                          script: previewScript,
                        })
                        setAttempt((value) => value + 1)
                      }}
                    >
                      <PlayIcon />
                      Run dev command
                    </Button>
                  ) : previewSetupError && previewScriptFix ? null : (
                    <Button
                      variant='outline'
                      size='sm'
                      onClick={() => {
                        autoStartRequested.current = false
                        setManualPreviewStarting(false)
                        setPreviewStartError(null)
                        setAttempt((value) => value + 1)
                      }}
                    >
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
  if (checksOwner && ownerChecked !== props.params.url) {
    return (
      <div className='flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground'>
        <p>Checking project preview…</p>
        <ProcessLogsCard
          label='Preview check progress'
          steps={checkSteps({ checkingOwner: true })}
          output={bootLines}
          actions={restartButton}
        />
      </div>
    )
  }
  if (conflict && openedAnyway !== props.params.url) {
    return (
      <PortConflictNotice
        conflict={conflict}
        onMove={async (port) => {
          await moveMainPreviewPort(port)
          // The new address starts the project's own preview when it is free.
          autoStartRequested.current = false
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
      {window.agentCenterDesktop ? (
        <WebsiteToolbar
          previewId={previewId}
          initialUrl={props.params.url}
          mainFavoriteUrl={mainFavorite?.url}
        />
      ) : null}
      <div className='flex min-h-0 flex-1'>
        {window.agentCenterDesktop && props.params.url === 'about:blank' ? (
          <NewTabFavorites previewId={previewId} />
        ) : null}
        {window.agentCenterDesktop ? (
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
