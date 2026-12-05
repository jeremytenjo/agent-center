import { projectStorageKey } from '../../lib/projectStorage/projectStorage'
import {
  lazy,
  Suspense,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  DockviewDefaultTab,
  DockviewReact,
  themeDark,
  type BuiltInContextMenuItem,
  type ReactContextMenuItemConfig,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanel,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
  type IDockviewHeaderActionsProps,
} from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'
import {
  FileIcon,
  GlobeIcon,
  PlayIcon,
  PlusIcon,
  RotateCwIcon,
  XIcon,
} from 'lucide-react'

import { NativePreview } from '../../components/PreviewWorkspace/NativePreview'
import {
  PreviewScriptPicker,
  type PreviewScriptOption,
} from '../../components/PreviewScriptPicker/PreviewScriptPicker'
import { FileBreadcrumbs } from '../../components/FileEdit/FileBreadcrumbs'
import { Button } from '../../components/ui/button'
import { PinStateIcon } from '../../components/ui/PinStateIcon'
import { apiGet, apiUrl } from '../../utils/api'
import { getProjectMedia } from '../../lib/projectMedia/projectMedia'
import {
  getNpmScriptRunsSnapshot,
  subscribeNpmScriptRuns,
  workspaceHasNpmScriptRun,
} from '../../lib/npmScriptRuns'
import {
  getTerminalActivitySnapshot,
  subscribeTerminalActivity,
} from '../../lib/terminalActivity'
import {
  moveMainPreviewPort,
  restartWorkspaceDevServer,
} from '../../lib/workspaceServers'
import {
  PortConflictNotice,
  type PortConflict,
} from '../../components/PortConflictNotice/PortConflictNotice'
import {
  MAIN_WORKSPACE_ID,
  useActiveWorkspaceId,
} from '../../lib/workspaceScope/workspaceScope'
import { withAgentCenterParams } from '../../lib/agentFeatureUrl'
import { requestPreviewTerminalRun } from '../../lib/previewTerminalRun'
import {
  getPreviewTerminalOutputSnapshot,
  subscribePreviewTerminalOutput,
} from '../../lib/previewTerminalOutput/previewTerminalOutput'
import { cn } from '../../lib/utils'
import {
  ProcessLogsCard,
  type ProcessLogStep,
} from '../../components/ProcessLogsCard/ProcessLogsCard'
import { useDockviewTabNavigation } from '../../hooks/useDockviewTabNavigation/useDockviewTabNavigation'
import { useDockTabCycle } from '../../hooks/useDockTabCycle/useDockTabCycle'
import { getPersistablePreviewUrl, readWorkspaceLayout } from './utils/workspaceLayout'
import { pendingWorkspaceBrowserUrlKey } from '../../lib/workspaceBrowser/workspaceBrowser'
import { WebsiteToolbar } from './WebsiteToolbar'
import {
  getBrowserFavoritesSnapshot,
  loadBrowserFavorites,
  setBrowserFavorite,
  subscribeBrowserFavorites,
} from '../../lib/browserFavorites'
import {
  getBrowserHistorySnapshot,
  loadBrowserHistory,
  safeFavicon,
  subscribeBrowserHistory,
} from '../../lib/browserHistory'
import {
  resolvePreviewScript,
  shouldStartPreview,
  type PreviewStatus,
} from './utils/previewScript'
import {
  includeMainPreviewFavorite,
  mainPreviewFavorite,
} from './utils/mainPreviewFavorite'
import type { BrowserHistoryEntry } from '../../lib/browserHistory'
import { Skeleton } from '../../components/ui/skeleton'

const FileEdit = lazy(() =>
  import('../../components/FileEdit/FileEdit').then((module) => ({
    default: module.FileEdit,
  })),
)

type WebsiteParams = {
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
type DockviewLayout = Parameters<DockviewApi['fromJSON']>[0]
type ClosedTab = {
  id: string
  component: string
  tabComponent?: string
  title?: string
  params?: Record<string, unknown>
  renderer?: 'always' | 'onlyWhenVisible'
  groupId?: string
}
const WorkspaceIdentityContext = createContext('main')
const MainPreviewFavoriteContext = createContext<BrowserHistoryEntry | null>(null)
const previewIdFor = (props: { workspaceId: string; panelId: string }): string =>
  `workspace-${props.workspaceId}-${props.panelId}`

function FavoriteFavicon(props: { url: string; favicon?: string; className?: string }) {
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

function NewTabFavorites(props: { previewId: string }) {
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

function WebsiteTab(props: IDockviewPanelHeaderProps<WebsiteParams>) {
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

function WebsitePanel(props: IDockviewPanelProps<WebsiteParams>) {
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
      apiGet<{ scripts: PreviewScriptOption[] }>({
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
        if (resolved.script && resolved.command) {
          setPreviewScript(resolved.script)
          setPreviewCommand(resolved.command)
        }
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

type FileParams = {
  path: string
  line?: number
  column?: number
  dirty?: boolean
  pinned?: boolean
}
function closePanel(props: { panel: IDockviewPanel; workspaceId?: string }): void {
  if ((props.panel.params as { pinned?: boolean } | undefined)?.pinned) return
  if (
    (props.panel.params as FileParams | undefined)?.dirty &&
    !window.confirm('Discard unsaved changes?')
  )
    return
  if (props.workspaceId && props.panel.view.contentComponent === 'website')
    window.agentCenterDesktop?.removePreview(
      previewIdFor({ workspaceId: props.workspaceId, panelId: props.panel.id }),
    )
  props.panel.api.close()
}
function FilePanel(props: IDockviewPanelProps<FileParams>) {
  const workspaceId = useContext(WorkspaceIdentityContext)
  const { media } = getProjectMedia({ path: props.params.path })
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [props.params.path, workspaceId])
  if (media) {
    const source = apiUrl(
      `/api/project/media?path=${encodeURIComponent(props.params.path)}&workspace=${encodeURIComponent(workspaceId)}`,
    )
    const filename = props.params.path.split('/').pop() ?? props.params.path
    return (
      <div className='flex size-full min-h-0 flex-col'>
        <div className='border-b border-border px-3 py-2'>
          <FileBreadcrumbs path={props.params.path} />
        </div>
        {failed ? (
          <p role='alert' className='p-4 text-sm text-destructive'>
            Could not preview this file.
          </p>
        ) : media.kind === 'pdf' ? (
          <iframe
            title={filename}
            src={source}
            className='min-h-0 w-full flex-1 border-0'
          />
        ) : (
          <div className='flex min-h-0 flex-1 items-center justify-center overflow-auto p-4'>
            {media.kind === 'image' ? (
              <img
                src={source}
                alt={filename}
                onError={() => setFailed(true)}
                className='max-h-full max-w-full object-contain'
              />
            ) : media.kind === 'video' ? (
              <video
                src={source}
                controls
                preload='metadata'
                onError={() => setFailed(true)}
                className='max-h-full max-w-full'
                aria-label={filename}
              />
            ) : (
              <audio
                src={source}
                controls
                preload='metadata'
                onError={() => setFailed(true)}
                className='w-full max-w-xl'
                aria-label={filename}
              />
            )}
          </div>
        )}
      </div>
    )
  }
  return (
    <Suspense fallback={<Skeleton className='m-3 h-8' aria-label='Loading editor' />}>
      <FileEdit
        path={props.params.path}
        line={props.params.line}
        column={props.params.column}
        onDirtyChange={(dirty) => {
          if (((props.api.getParameters() as FileParams).dirty ?? false) !== dirty)
            props.api.updateParameters({ ...props.api.getParameters(), dirty })
        }}
      />
    </Suspense>
  )
}
function FileTab(props: IDockviewPanelHeaderProps<FileParams>) {
  const [dirty, setDirty] = useState(false)
  const [pinned, setPinned] = useState(props.params.pinned === true)
  useEffect(() => {
    setDirty(props.params.dirty === true)
    setPinned(props.params.pinned === true)
    const subscription = props.api.onDidParametersChange((params) => {
      setDirty((params as FileParams).dirty === true)
      setPinned((params as FileParams).pinned === true)
    })
    return () => subscription.dispose()
  }, [props.api, props.params.dirty, props.params.pinned])
  return (
    <div className='flex h-full items-center gap-1 pr-0.5 pl-2'>
      {pinned ? (
        <PinStateIcon
          pinned
          label='Pinned'
          className='size-3 shrink-0 text-muted-foreground'
        />
      ) : null}
      <FileIcon className='size-3.5 text-muted-foreground' />
      <span className='max-w-48 truncate text-sm' title={props.params.path}>
        {props.api.title}
        {dirty ? ' •' : ''}
      </span>
      {!pinned ? (
        <Button
          variant='ghost'
          size='icon-xs'
          aria-label={`Close ${props.api.title}`}
          onClick={(event) => {
            event.stopPropagation()
            const panel = props.containerApi.getPanel(props.api.id)
            if (panel) closePanel({ panel })
          }}
        >
          <XIcon />
        </Button>
      ) : null}
    </div>
  )
}
const components = { website: WebsitePanel, file: FilePanel }
const tabComponents = { websiteTab: WebsiteTab, fileTab: FileTab }
const AddWebsiteContext = createContext<(props: { groupId?: string }) => void>(() => {})

function AddWebsiteAction(props: IDockviewHeaderActionsProps) {
  const open = useContext(AddWebsiteContext)
  return (
    <Button
      variant='ghost'
      size='icon-sm'
      className='mr-1.5'
      aria-label='Add website tab'
      title='Add website tab'
      onClick={() => open({ groupId: props.group.id })}
    >
      <PlusIcon />
    </Button>
  )
}

export function WorkspaceDock(props: {
  active?: boolean
  projectName: string
  projectUrl: string
  mainProjectUrl: string
  mainProjectName: string
  projectFavicon?: string
  /** The selected worktree's id, so the panel can control its dev server. */
  workspaceId?: string
  workspaceName?: string
  projectStarting?: boolean
  projectMessage?: string
  fileRequest?: { path: string; id: number } | null
  onFileRequestHandled?: (id: number) => void
}) {
  const dock = useRef<DockviewApi | null>(null)
  const active = useRef(props.active !== false)
  active.current = props.active !== false
  const dockElement = useRef<HTMLDivElement>(null)
  useDockTabCycle({ api: dock, container: dockElement })
  const layoutReady = useRef(false)
  const closedTabs = useRef<ClosedTab[]>([])
  const request = useRef(props.fileRequest)
  const handledRequest = useRef<number | null>(null)
  request.current = props.fileRequest
  const project = useRef({
    name: props.projectName,
    url: props.projectUrl,
    favicon: props.projectFavicon,
    starting: props.projectStarting === true,
    message: props.projectMessage,
    workspaceId: props.workspaceId,
    workspaceName: props.workspaceName,
  })
  useDockviewTabNavigation({ api: dock, container: dockElement })

  const syncProjectPanel = (): void => {
    const panel = dock.current?.getPanel('project')
    if (!panel) return
    panel.api.setTitle(project.current.name)
    panel.api.updateParameters({
      url: project.current.url,
      project: true,
      starting: project.current.starting,
      devMessage: project.current.message,
      workspaceId: project.current.workspaceId,
      workspaceName: project.current.workspaceName,
      ...(project.current.favicon ? { favicon: project.current.favicon } : {}),
    })
  }

  useEffect(() => {
    openRequestedFile()
  }, [props.fileRequest])
  useEffect(() => {
    window.dispatchEvent(new Event('workspace-preview-update'))
    if (props.active !== false) openRequestedFile()
  }, [props.active])

  const openFile = (path: string, line?: number, column?: number): void => {
    if (!path || !dock.current || !layoutReady.current || !active.current) return
    const id = `file:${path}`
    const existing = dock.current.getPanel(id)
    if (existing) {
      existing.api.setActive()
      if (line)
        window.dispatchEvent(
          new CustomEvent('workspace-reveal-file', {
            detail: { path, line, ...(column ? { column } : {}) },
          }),
        )
      return
    }
    dock.current.addPanel({
      id,
      component: 'file',
      tabComponent: 'fileTab',
      title: path.split('/').pop() ?? path,
      params: { path, line, column },
      renderer: 'always',
    })
  }
  function reopenClosedTab(): void {
    if (!active.current || !dock.current || !layoutReady.current) return
    const closed = closedTabs.current.pop()
    if (!closed) return
    const existing = dock.current.getPanel(closed.id)
    if (existing) {
      existing.api.setActive()
      return
    }
    const tabComponent =
      closed.tabComponent ??
      (closed.component === 'file'
        ? 'fileTab'
        : closed.component === 'website'
          ? 'websiteTab'
          : undefined)
    const params =
      closed.component === 'file' && closed.params
        ? { ...closed.params, dirty: false }
        : closed.params
    const group = closed.groupId
      ? dock.current.groups.find((candidate) => candidate.id === closed.groupId)
      : undefined
    const referenceGroup = group ?? dock.current.activeGroup
    const panel = dock.current.addPanel({
      id: closed.id,
      component: closed.component,
      ...(tabComponent ? { tabComponent } : {}),
      title:
        closed.title ??
        (closed.component === 'file'
          ? closed.id.slice('file:'.length).split('/').pop()
          : 'New tab'),
      ...(params ? { params } : {}),
      ...(closed.renderer ? { renderer: closed.renderer } : {}),
      ...(referenceGroup
        ? {
            position: {
              referenceGroup: referenceGroup.id,
              direction: 'within' as const,
            },
          }
        : {}),
    })
    panel.api.setActive()
  }

  const openRequestedFile = (): void => {
    if (
      !layoutReady.current ||
      !active.current ||
      !request.current ||
      handledRequest.current === request.current.id
    )
      return
    handledRequest.current = request.current.id
    openFile(request.current.path)
    props.onFileRequestHandled?.(request.current.id)
  }

  useEffect(() => {
    project.current = {
      name: props.projectName,
      url: props.projectUrl,
      favicon: props.projectFavicon,
      starting: props.projectStarting === true,
      message: props.projectMessage,
      workspaceId: props.workspaceId,
      workspaceName: props.workspaceName,
    }
    syncProjectPanel()
  }, [
    props.projectName,
    props.projectUrl,
    props.projectFavicon,
    props.projectStarting,
    props.projectMessage,
    props.workspaceId,
    props.workspaceName,
  ])

  useEffect(() => {
    // Native previews float above the layout and block tab drop targets, so
    // they are hidden while a tab is dragged. Sash resizing leaves them
    // visible: hiding a preview for every resize fires visibilitychange in the
    // page and makes it reflow or re-fetch its content.
    let sashDragging = false
    const updatePreview = (): void => {
      window.dispatchEvent(new Event('workspace-preview-update'))
    }
    const startTabDrag = (): void => {
      document.body.setAttribute('data-workspace-dragging', '')
      updatePreview()
    }
    const endTabDrag = (): void => {
      document.body.removeAttribute('data-workspace-dragging')
      updatePreview()
    }
    const pointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Element) || !event.target.closest('.dv-sash')) return
      sashDragging = true
      updatePreview()
    }
    const pointerEnd = (): void => {
      if (!sashDragging) return
      sashDragging = false
      updatePreview()
    }
    const dragStart = (event: DragEvent): void => {
      if (event.target instanceof Element && dockElement.current?.contains(event.target))
        startTabDrag()
    }
    document.addEventListener('dragstart', dragStart, true)
    document.addEventListener('dragend', endTabDrag, true)
    document.addEventListener('drop', endTabDrag, true)
    document.addEventListener('pointerdown', pointerDown, true)
    window.addEventListener('pointerup', pointerEnd, true)
    window.addEventListener('pointercancel', pointerEnd, true)
    window.addEventListener('blur', endTabDrag)
    return () => {
      endTabDrag()
      document.removeEventListener('dragstart', dragStart, true)
      document.removeEventListener('dragend', endTabDrag, true)
      document.removeEventListener('drop', endTabDrag, true)
      document.removeEventListener('pointerdown', pointerDown, true)
      window.removeEventListener('pointerup', pointerEnd, true)
      window.removeEventListener('pointercancel', pointerEnd, true)
      window.removeEventListener('blur', endTabDrag)
    }
  }, [])

  // OAuth popups open as tabs next to the page that opened them, and close
  // with their page, like VS Code's integrated browser.
  useEffect(() => {
    const bridge = window.agentCenterDesktop
    const prefix = `workspace-${props.workspaceId ?? 'main'}-`
    const unsubscribePopup = bridge?.onPreviewPopupTab?.((request) => {
      if (!request.openerId.startsWith(prefix)) return
      const opener = dock.current?.getPanel(request.openerId.slice(prefix.length))
      let title = 'New tab'
      try {
        title = new URL(request.url).hostname || title
      } catch {
        /* Keep the default title. */
      }
      addWebsiteTab({
        id: request.panelId,
        url: request.url,
        title,
        groupId: opener?.api.group.id,
      })
    })
    // An agent's own tab opens in the workspace the user is looking at, so
    // they can watch it work; main adopts the view it already loaded.
    const unsubscribeAgentTab = bridge?.onPreviewAgentTab?.((request) => {
      if (!active.current) return
      let title = 'Agent tab'
      try {
        title = new URL(request.url).hostname || title
      } catch {
        /* Keep the default title. */
      }
      addWebsiteTab({ id: request.panelId, url: request.url, title })
    })
    const unsubscribeClosed = bridge?.onPreviewClosed?.((request) => {
      if (!request.id.startsWith(prefix)) return
      const panel = dock.current?.getPanel(request.id.slice(prefix.length))
      if (!panel || panel.view.contentComponent !== 'website') return
      panel.api.close()
      save()
    })
    return () => {
      unsubscribePopup?.()
      unsubscribeAgentTab?.()
      unsubscribeClosed?.()
    }
  }, [])

  useEffect(() => {
    return window.agentCenterDesktop?.onPreviewState((state) => {
      const prefix = `workspace-${props.workspaceId ?? 'main'}-`
      if (!state.id.startsWith(prefix)) return
      const panel = dock.current?.getPanel(state.id.slice(prefix.length))
      if (!panel || panel.view.contentComponent !== 'website') return
      const params = (panel.params ?? {}) as WebsiteParams
      const { url } = getPersistablePreviewUrl({
        url: state.url,
        loading: state.loading,
        project: params.project === true,
      })
      if (!url || url === params.url) return
      panel.api.updateParameters({ ...params, url })
      save()
    })
  }, [])

  useEffect(() => {
    const refresh = () => {
      if (!active.current) return
      const panel = dock.current?.activePanel
      if (!panel) return
      window.dispatchEvent(
        new CustomEvent('workspace-refresh-preview', {
          detail: previewIdFor({
            workspaceId: props.workspaceId ?? 'main',
            panelId: panel.id,
          }),
        }),
      )
    }
    const addWebsite = () => {
      if (active.current) addWebsiteTab({})
    }
    const openBrowserUrl = (event: Event) => {
      if (!active.current || !dock.current || !layoutReady.current) return
      const detail = (event as CustomEvent<{ url?: unknown }>).detail
      if (!detail || typeof detail.url !== 'string') return
      let url: URL
      try {
        url = new URL(detail.url)
      } catch {
        return
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return
      event.preventDefault()
      addWebsiteTab({
        url: url.href,
        title: url.hostname,
        groupId: dock.current?.getPanel('project')?.api.group.id,
      })
      window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
    }
    const handleOpenFile = (event: Event) => {
      if (!active.current) return
      const detail = (event as CustomEvent<unknown>).detail
      if (typeof detail === 'string') {
        openFile(detail)
        return
      }
      if (
        detail &&
        typeof detail === 'object' &&
        typeof (detail as { path?: unknown }).path === 'string'
      ) {
        const file = detail as { path: string; line?: unknown; column?: unknown }
        openFile(
          file.path,
          typeof file.line === 'number' ? file.line : undefined,
          typeof file.column === 'number' ? file.column : undefined,
        )
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!active.current) return
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey) return
      if (event.isComposing || event.repeat) return
      if (event.key.toLowerCase() !== 't') return
      event.preventDefault()
      event.stopPropagation()
      reopenClosedTab()
    }
    const closeActiveTab = () => {
      if (!active.current) return
      const panel = dock.current?.activePanel
      if (!panel) return
      const params = (panel.params ?? {}) as WebsiteParams
      if (params.project || params.pinned) return
      closePanel({ panel, workspaceId: props.workspaceId ?? 'main' })
    }
    window.addEventListener('workspace-refresh-focused-preview', refresh)
    window.addEventListener('workspace-add-website', addWebsite)
    window.addEventListener('workspace-open-browser-url', openBrowserUrl)
    window.addEventListener('workspace-open-file', handleOpenFile)
    window.addEventListener('workspace-close-active-website-tab', closeActiveTab)
    window.addEventListener('workspace-reopen-closed-tab', reopenClosedTab)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('workspace-refresh-focused-preview', refresh)
      window.removeEventListener('workspace-add-website', addWebsite)
      window.removeEventListener('workspace-open-browser-url', openBrowserUrl)
      window.removeEventListener('workspace-open-file', handleOpenFile)
      window.removeEventListener('workspace-close-active-website-tab', closeActiveTab)
      window.removeEventListener('workspace-reopen-closed-tab', reopenClosedTab)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [])

  const addWebsiteTab = (props: {
    id?: string
    groupId?: string
    url?: string
    title?: string
  }): void => {
    if (!dock.current || !layoutReady.current) return
    const panel = dock.current.addPanel({
      id: props.id ?? crypto.randomUUID(),
      component: 'website',
      tabComponent: 'websiteTab',
      title: props.title ?? 'New tab',
      params: { url: props.url ?? 'about:blank' },
      ...(props.groupId
        ? { position: { referenceGroup: props.groupId, direction: 'within' as const } }
        : {}),
    })
    if (props.url) return
    const focusAddress = (attempt = 0): void => {
      const input = panel.view.content.element.querySelector<HTMLInputElement>(
        'input[aria-label="Content tab address"]',
      )
      if (!input) {
        if (attempt < 8) requestAnimationFrame(() => focusAddress(attempt + 1))
        return
      }
      input.focus()
      input.select()
    }
    requestAnimationFrame(() => focusAddress())
  }

  const save = (): void => {
    if (!dock.current || !layoutReady.current) return
    const snapshot = { version: 1, layout: dock.current.toJSON() }
    try {
      window.localStorage.setItem(
        projectStorageKey({
          key: `agent-center-workspace-preview-v1:${props.workspaceId ?? 'main'}`,
        }),
        JSON.stringify(snapshot),
      )
    } catch {
      /* Keep the current layout. */
    }
    void Promise.resolve(
      window.agentCenterDesktop?.saveLayout(snapshot, {
        scope: 'workspace',
        workspaceId: props.workspaceId ?? 'main',
      }),
    ).catch(() => undefined)
  }

  const togglePin = (props: { panel: IDockviewPanel }): void => {
    const params = (props.panel.params ?? {}) as { pinned?: boolean }
    props.panel.api.updateParameters({
      ...params,
      pinned: params.pinned === true ? undefined : true,
    })
    save()
  }

  const tabMenuItems = (props: {
    panel: IDockviewPanel
  }): (BuiltInContextMenuItem | ReactContextMenuItemConfig)[] => {
    const pinned = ((props.panel.params ?? {}) as { pinned?: boolean }).pinned === true
    return [
      {
        label: pinned ? 'Unpin tab' : 'Pin tab',
        action: () => togglePin({ panel: props.panel }),
      },
      'separator',
      {
        label: 'Close tab',
        action: () =>
          closePanel({
            panel: props.panel,
            workspaceId: project.current.workspaceId ?? 'main',
          }),
        disabled: props.panel.id === 'project' || pinned,
      },
    ]
  }

  const openPendingBrowserUrl = (): void => {
    let pending: string | null = null
    try {
      pending = window.sessionStorage.getItem(
        projectStorageKey({ key: pendingWorkspaceBrowserUrlKey }),
      )
    } catch {
      return
    }
    if (!pending) return
    try {
      window.sessionStorage.removeItem(
        projectStorageKey({ key: pendingWorkspaceBrowserUrlKey }),
      )
    } catch {
      return
    }
    let url: URL
    try {
      url = new URL(pending)
    } catch {
      return
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return
    addWebsiteTab({
      url: url.href,
      title: url.hostname,
      groupId: dock.current?.getPanel('project')?.api.group.id,
    })
  }

  const restore = (event: DockviewReadyEvent): void => {
    void (async () => {
      try {
        let layout: DockviewLayout | null = null
        try {
          const local = window.localStorage.getItem(
            projectStorageKey({
              key: `agent-center-workspace-preview-v1:${props.workspaceId ?? 'main'}`,
            }),
          )
          const stored = local ? readWorkspaceLayout({ value: JSON.parse(local) }) : null
          layout = stored ? (stored.layout as unknown as DockviewLayout) : null
        } catch {
          /* Ignore invalid local data. */
        }
        try {
          const stored = readWorkspaceLayout({
            value: await window.agentCenterDesktop?.loadLayout({
              scope: 'workspace',
              workspaceId: props.workspaceId ?? 'main',
            }),
          })
          if (stored) layout = stored.layout as unknown as DockviewLayout
        } catch {
          /* Keep the local copy. */
        }
        if (layout) {
          // The stored project URL can name a port from a previous app run, so
          // rewrite it before the restored panel starts loading.
          const savedProject = (
            layout as { panels?: Record<string, { title?: string; params?: unknown }> }
          ).panels?.project
          if (savedProject) {
            const savedParams = (savedProject.params ?? {}) as WebsiteParams
            savedProject.title = project.current.name
            savedProject.params = {
              ...savedParams,
              url: project.current.url,
              project: true,
              ...(project.current.favicon ? { favicon: project.current.favicon } : {}),
            }
          }
          try {
            event.api.fromJSON(layout)
          } catch {
            event.api.clear()
          }
        }
        if (!event.api.getPanel('project')) {
          event.api.addPanel({
            id: 'project',
            component: 'website',
            tabComponent: 'websiteTab',
            title: project.current.name,
            params: {
              url: project.current.url,
              project: true,
              ...(project.current.favicon ? { favicon: project.current.favicon } : {}),
            },
          })
        }
        syncProjectPanel()
        event.api.onDidRemovePanel((panel) => {
          if (!layoutReady.current) return
          try {
            const state = panel.toJSON()
            if (state.id === 'project' || state.pinned) return
            let groupId: string | undefined
            try {
              groupId = panel.group?.id
            } catch {
              groupId = undefined
            }
            closedTabs.current.push({
              id: state.id,
              component:
                state.contentComponent ??
                (state.id.startsWith('file:') ? 'file' : 'website'),
              ...(state.tabComponent ? { tabComponent: state.tabComponent } : {}),
              ...(state.title ? { title: state.title } : {}),
              ...(state.params ? { params: state.params } : {}),
              ...(state.renderer ? { renderer: state.renderer } : {}),
              ...(groupId ? { groupId } : {}),
            })
            if (closedTabs.current.length > 25) closedTabs.current.shift()
          } catch {
            /* Ignore panels that cannot be serialized. */
          }
        })
        event.api.onDidLayoutChange(() => {
          window.dispatchEvent(new Event('workspace-preview-update'))
          save()
        })
        layoutReady.current = true
        openPendingBrowserUrl()
        openRequestedFile()
        save()
      } catch {
        // The workspace can close before the saved layout finishes loading.
      }
    })()
  }

  const ready = (event: DockviewReadyEvent): void => {
    dock.current = event.api
    restore(event)
  }

  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      <div ref={dockElement} className='min-h-0 flex-1'>
        <WorkspaceIdentityContext.Provider value={props.workspaceId ?? 'main'}>
          <MainPreviewFavoriteContext.Provider
            value={
              mainPreviewFavorite({
                url: props.mainProjectUrl,
                title: `${props.mainProjectName} · Main`,
                favicon: props.projectFavicon,
              }).favorite
            }
          >
            <AddWebsiteContext.Provider value={addWebsiteTab}>
              <DockviewReact
                className='size-full agent-center-subtabs'
                theme={themeDark}
                components={components}
                tabComponents={tabComponents}
                rightHeaderActionsComponent={AddWebsiteAction}
                getTabContextMenuItems={(params) => tabMenuItems({ panel: params.panel })}
                onReady={ready}
              />
            </AddWebsiteContext.Provider>
          </MainPreviewFavoriteContext.Provider>
        </WorkspaceIdentityContext.Provider>
      </div>
    </div>
  )
}
