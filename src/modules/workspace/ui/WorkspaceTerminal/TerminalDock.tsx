import { projectStorageKey } from '@agent-center/utils/project/projectStorage/projectStorage'
import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  DockviewReact,
  themeDark,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from 'dockview-react'
import { PlusIcon, TerminalIcon } from 'lucide-react'
import { Button } from '@agent-center/components/ui/button'
import { cn } from 'cn'
import { panelTabsClassName } from '@agent-center/components/ui/PanelTab/PanelTab'
import { PanelTab } from '@agent-center/components/ui/PanelTab/DockPanelTab/DockPanelTab'
import { forgetTerminalCommand } from './utils/terminalCommands/terminalCommands'
import { useDockPanelVisibility } from '../DockableWorkspace/DockableWorkspace'
import { Skeleton } from '@agent-center/components/ui/skeleton'
import { useDockviewTabNavigation } from '@agent-center/utils/navigation/useDockviewTabNavigation/useDockviewTabNavigation'
import { useDockTabCycle } from '@agent-center/utils/navigation/useDockTabCycle/useDockTabCycle'
import { useActiveWorkspaceId } from '../../lib/workspaceScope/workspaceScope'
import {
  subscribePreviewTerminalRun,
  takePreviewTerminalRun,
} from '../../lib/previewTerminalRun/previewTerminalRun'
import { resetPreviewTerminalOutput } from '../../lib/previewTerminalOutput/previewTerminalOutput'
import { getTerminalActivitySnapshot } from '../../lib/terminalActivity/terminalActivity'
import {
  getNpmScriptRun,
  startNpmScriptRun,
  stopNpmScriptRun,
} from '../../lib/npmScriptRuns/npmScriptRuns'
import { readWorkspaceLayout } from '@agent-center/pages/WorkspacePage/utils/workspaceLayout'
import { prepareTerminalLayout } from './utils/prepareTerminalLayout/prepareTerminalLayout'
import { idleShellPanel } from './utils/idleShellPanel/idleShellPanel'
import { desktopBridge } from '@agent-center/utils/host/host/host'

const WorkspaceTerminal = lazy(() =>
  import('./WorkspaceTerminal').then((module) => ({ default: module.WorkspaceTerminal })),
)

const storageKey = 'agent-center-terminal-layout-v1'
const PREVIEW_PANEL_ID = 'preview-dev'
const AddTerminalContext = createContext<() => void>(() => {})
type TerminalParams = {
  command?: string
  script?: string
  defaultTitle?: string
  preview?: boolean
  previewStart?: boolean
}

const TERMINAL_SKELETON_LINE_WIDTHS = [
  'w-48',
  'w-72 max-w-full',
  'w-56 max-w-full',
  'w-80 max-w-full',
  'w-40',
  'w-64 max-w-full',
]

function TerminalPanel(props: IDockviewPanelProps<TerminalParams>) {
  const defaultTitle = useRef(props.params.defaultTitle ?? props.api.title ?? 'Terminal')
  const visible = useDockPanelVisibility()
  const [opened, setOpened] = useState(visible)
  useEffect(() => {
    if (visible) setOpened(true)
  }, [visible])
  if (!opened && !visible && !props.params.command && !props.params.script) return null
  return (
    <Suspense
      fallback={
        <div
          role='status'
          aria-label='Loading terminal'
          className='absolute inset-0 flex flex-col gap-2 bg-background p-3'
        >
          {TERMINAL_SKELETON_LINE_WIDTHS.map((widthClass, index) => (
            <Skeleton key={index} className={`h-3.5 ${widthClass}`} />
          ))}
        </div>
      }
    >
      <WorkspaceTerminal
        sessionKey={props.api.id}
        command={props.params.command}
        script={props.params.script}
        preview={props.params.preview}
        previewStart={props.params.previewStart}
        onProcessChange={(title) => props.api.setTitle(title ?? defaultTitle.current)}
      />
    </Suspense>
  )
}

function TerminalTab(props: IDockviewPanelHeaderProps) {
  return (
    <PanelTab
      tab={props}
      icon={
        <TerminalIcon
          aria-hidden='true'
          className='size-3.5 shrink-0 text-muted-foreground'
        />
      }
      onClose={() => {
        window.dispatchEvent(
          new CustomEvent('workspace-terminal-close', { detail: props.api.id }),
        )
        props.api.close()
      }}
    />
  )
}

function AddTerminalAction() {
  const add = useContext(AddTerminalContext)
  return (
    <Button
      variant='ghost'
      size='icon-sm'
      className='mr-1.5'
      aria-label='New terminal'
      title='New terminal'
      onClick={add}
    >
      <PlusIcon />
    </Button>
  )
}

const components = { terminal: TerminalPanel }

export function TerminalDock() {
  const workspaceId = useActiveWorkspaceId()
  const element = useRef<HTMLDivElement>(null)
  const dock = useRef<DockviewApi | null>(null)
  const ready = useRef(false)
  const effectGeneration = useRef(0)
  useDockTabCycle({ api: dock, container: element })
  const pendingRuns = useRef<
    {
      title: string
      command: string
      script?: string
      background?: boolean
      preview?: boolean
      forceNew?: boolean
      previewStart?: boolean
    }[]
  >([])
  useDockviewTabNavigation({ api: dock, container: element })
  const add = () => {
    if (!dock.current || !ready.current) return
    dock.current.addPanel({
      id: crypto.randomUUID(),
      component: 'terminal',
      title: `Terminal ${dock.current.panels.length + 1}`,
      params: { defaultTitle: `Terminal ${dock.current.panels.length + 1}` },
      renderer: 'always',
    })
  }

  useEffect(() => {
    const addTerminal = () => add()
    const closeActiveTerminal = () => {
      const panel = dock.current?.activePanel
      if (!panel) return
      window.dispatchEvent(
        new CustomEvent('workspace-terminal-close', { detail: panel.id }),
      )
      panel.api.close()
    }
    window.addEventListener('workspace-add-terminal', addTerminal)
    window.addEventListener('workspace-close-active-terminal-tab', closeActiveTerminal)
    return () => {
      window.removeEventListener('workspace-add-terminal', addTerminal)
      window.removeEventListener(
        'workspace-close-active-terminal-tab',
        closeActiveTerminal,
      )
    }
  }, [])
  const runScript = useCallback(
    (props: {
      title: string
      command: string
      script?: string
      background?: boolean
      preview?: boolean
      forceNew?: boolean
      previewStart?: boolean
      replaceScript?: string
    }) => {
      if (!dock.current || !ready.current) {
        pendingRuns.current.push(props)
        return
      }
      if (props.preview) {
        // Replace every earlier preview terminal. The shared 'preview-dev'
        // session is replaced by the server when the new panel connects; any
        // other preview panel is disposed so its dev server frees the port.
        ;[...dock.current.panels].forEach((panel) => {
          const params = (panel.params ?? {}) as TerminalParams
          if (
            !params.preview &&
            panel.id !== PREVIEW_PANEL_ID &&
            !(props.script && params.script === props.script) &&
            !(props.replaceScript && params.script === props.replaceScript)
          )
            return
          stopNpmScriptRun(panel.id, workspaceId)
          if (panel.id === PREVIEW_PANEL_ID)
            forgetTerminalCommand({ sessionKey: panel.id, workspaceId })
          else
            window.dispatchEvent(
              new CustomEvent('workspace-terminal-close', { detail: panel.id }),
            )
          panel.api.close()
        })
        forgetTerminalCommand({ sessionKey: PREVIEW_PANEL_ID, workspaceId })
        resetPreviewTerminalOutput({ workspaceId })
      } else if (props.script && !props.forceNew) {
        const existing = getNpmScriptRun(props.script, workspaceId)
        if (existing) {
          const panel = dock.current.panels.find((item) => item.id === existing.panelId)
          if (panel) {
            if (props.background) return
            panel.api.setActive()
            window.dispatchEvent(
              new CustomEvent('workspace-show-panel', { detail: 'terminal' }),
            )
            return
          }
          stopNpmScriptRun(existing.panelId, workspaceId)
        }
      }
      const panelId = props.preview ? PREVIEW_PANEL_ID : crypto.randomUUID()
      // The dev command takes the place of an idle shell (usually Terminal 1)
      // instead of opening a second tab next to it.
      const replaced = props.preview
        ? idleShellPanel({
            panels: dock.current.panels.map((item) => ({
              id: item.id,
              params: item.params as Record<string, unknown> | undefined,
            })),
            activities: getTerminalActivitySnapshot().filter(
              (activity) => activity.workspaceId === workspaceId,
            ),
          }).panelId
        : null
      const panel = dock.current.addPanel({
        id: panelId,
        component: 'terminal',
        title: props.title,
        renderer: 'always',
        ...(replaced
          ? {
              position: {
                referencePanel: replaced,
                direction: 'within' as const,
                // Where the idle shell's tab was.
                index: Math.max(
                  0,
                  dock.current.panels
                    .find((item) => item.id === replaced)
                    ?.group.panels.findIndex((item) => item.id === replaced) ?? 0,
                ),
              },
            }
          : {}),
        params: {
          command: props.command,
          defaultTitle: props.title,
          ...(props.preview ? { preview: true } : {}),
          ...(props.previewStart ? { previewStart: true } : {}),
          ...(props.script ? { script: props.script } : {}),
        },
      })
      if (replaced) {
        const idle = dock.current.panels.find((item) => item.id === replaced)
        if (idle) {
          window.dispatchEvent(
            new CustomEvent('workspace-terminal-close', { detail: idle.id }),
          )
          idle.api.close()
        }
      }
      if (props.script)
        startNpmScriptRun({
          script: props.script,
          panelId,
          workspaceId,
          startedAt: Date.now(),
        })
      if (!props.background) {
        panel.api.setActive()
        window.dispatchEvent(
          new CustomEvent('workspace-show-panel', { detail: 'terminal' }),
        )
      }
    },
    [workspaceId],
  )
  const save = () => {
    if (
      !dock.current ||
      !ready.current ||
      dock.current.panels.length === 0 ||
      !element.current?.clientWidth ||
      !element.current.clientHeight
    )
      return
    // Strip one-shot commands from a copy; Dockview's snapshot shares panel parameters.
    const snapshot = {
      version: 1,
      layout: prepareTerminalLayout({ layout: dock.current.toJSON() }).layout,
    }
    try {
      localStorage.setItem(
        projectStorageKey({ key: `${storageKey}:${workspaceId}` }),
        JSON.stringify(snapshot),
      )
    } catch {
      /* Keep the active layout. */
    }
    void desktopBridge()
      ?.saveLayout(snapshot, { scope: 'terminal', workspaceId })
      .catch(() => undefined)
  }
  const onReady = (event: DockviewReadyEvent) => {
    dock.current = event.api
    void (async () => {
      let layout = null
      try {
        const value = localStorage.getItem(
          projectStorageKey({ key: `${storageKey}:${workspaceId}` }),
        )
        if (value) layout = readWorkspaceLayout({ value: JSON.parse(value) })
      } catch {
        /* Use the default layout. */
      }
      try {
        const value = await desktopBridge()?.loadLayout({
          scope: 'terminal',
          workspaceId,
        })
        const saved = readWorkspaceLayout({ value })
        if (saved) layout = saved
      } catch {
        /* Use the local layout. */
      }
      if (dock.current !== event.api) return
      if (layout) {
        try {
          event.api.fromJSON(
            prepareTerminalLayout({ layout: layout.layout })
              .layout as unknown as Parameters<DockviewApi['fromJSON']>[0],
          )
        } catch {
          event.api.clear()
        }
      }
      if (event.api.panels.length === 0)
        event.api.addPanel({
          id: 'terminal-default',
          component: 'terminal',
          title: 'Terminal 1',
          params: { defaultTitle: 'Terminal 1' },
          renderer: 'always',
        })
      ready.current = true
      const pending = pendingRuns.current
      pendingRuns.current = []
      pending.forEach((run) => runScript(run))
      const preview = takePreviewTerminalRun({ workspaceId }).request
      if (preview)
        runScript({ ...preview, background: true, preview: true, previewStart: true })
      event.api.onDidLayoutChange(save)
      event.api.onDidRemovePanel((panel) => {
        stopNpmScriptRun(panel.id, workspaceId)
        if (ready.current && event.api.panels.length === 0) add()
      })
      save()
    })()
  }
  useEffect(() => {
    const target = element.current
    if (!target || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        if (!dock.current || !ready.current) return
        const run = getNpmScriptRun('dev', workspaceId)
        const panel = run ? dock.current.getPanel(run.panelId) : undefined
        if (panel) panel.api.setActive()
      },
      { threshold: 0.2 },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [workspaceId])

  useEffect(() => {
    if (!element.current || typeof ResizeObserver === 'undefined') return
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new ResizeObserver(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => save(), 200)
    })
    observer.observe(element.current)
    return () => {
      observer.disconnect()
      if (timer) clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    const start = () => {
      if (!ready.current) return
      const preview = takePreviewTerminalRun({ workspaceId }).request
      if (preview)
        runScript({ ...preview, background: true, preview: true, previewStart: true })
    }
    const unsubscribe = subscribePreviewTerminalRun(start)
    start()
    return unsubscribe
  }, [runScript, workspaceId])

  useEffect(() => {
    const run = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          title?: unknown
          command?: unknown
          script?: unknown
          forceNew?: unknown
          background?: unknown
          previewStart?: unknown
        }>
      ).detail
      if (typeof detail?.title !== 'string' || typeof detail.command !== 'string') return
      runScript({
        title: detail.title,
        command: detail.command,
        script: typeof detail.script === 'string' ? detail.script : undefined,
        forceNew: detail.forceNew === true,
        background: detail.background === true,
        previewStart: detail.previewStart === true,
      })
    }
    window.addEventListener('workspace-terminal-run', run)
    return () => window.removeEventListener('workspace-terminal-run', run)
  }, [runScript])

  useEffect(() => {
    const generation = ++effectGeneration.current
    const finish = () => {
      save()
    }
    window.addEventListener('pagehide', finish)
    return () => {
      window.removeEventListener('pagehide', finish)
      finish()
      queueMicrotask(() => {
        if (effectGeneration.current !== generation) return
        ready.current = false
        dock.current = null
      })
    }
  }, [])
  return (
    <div ref={element} className='size-full min-h-0 min-w-0 overflow-hidden'>
      <AddTerminalContext.Provider value={add}>
        <DockviewReact
          className={cn('size-full', panelTabsClassName)}
          theme={themeDark}
          components={components}
          defaultTabComponent={TerminalTab}
          defaultRenderer='always'
          disableFloatingGroups
          rightHeaderActionsComponent={AddTerminalAction}
          onReady={onReady}
        />
      </AddTerminalContext.Provider>
    </div>
  )
}
