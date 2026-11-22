import { createContext, useCallback, useContext, useEffect, useRef } from 'react'
import {
  DockviewDefaultTab,
  DockviewReact,
  themeDark,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from 'dockview-react'
import { PlusIcon, TerminalIcon } from 'lucide-react'
import { Button } from '../ui/button'
import { WorkspaceTerminal } from './WorkspaceTerminal'
import { readWorkspaceLayout } from '../../pages/WorkspacePage/utils/workspaceLayout'
import {
  clearNpmScriptRuns,
  getNpmScriptRun,
  startNpmScriptRun,
  stopNpmScriptRun,
} from '../../lib/npmScriptRuns'

const storageKey = 'agent-center-terminal-layout-v1'
const AddTerminalContext = createContext<() => void>(() => {})
type TerminalParams = { command?: string; script?: string }

function TerminalPanel(props: IDockviewPanelProps<TerminalParams>) {
  return (
    <WorkspaceTerminal
      sessionKey={props.api.id}
      command={props.params.command}
      exitAfterCommand={Boolean(props.params.script)}
    />
  )
}

function TerminalTab(props: IDockviewPanelHeaderProps) {
  return (
    <div className='flex min-w-0 items-center gap-1'>
      <TerminalIcon
        aria-hidden='true'
        className='ml-1 size-3.5 shrink-0 text-muted-foreground'
      />
      <DockviewDefaultTab
        api={props.api}
        containerApi={props.containerApi}
        params={props.params}
        tabLocation={props.tabLocation}
        closeActionOverride={() => {
          window.dispatchEvent(
            new CustomEvent('workspace-terminal-close', { detail: props.api.id }),
          )
          props.api.close()
        }}
      />
    </div>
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
  const element = useRef<HTMLDivElement>(null)
  const dock = useRef<DockviewApi | null>(null)
  const ready = useRef(false)
  const effectGeneration = useRef(0)
  const pendingRuns = useRef<{ title: string; command: string; script?: string }[]>([])
  const add = () => {
    if (!dock.current || !ready.current) return
    dock.current.addPanel({
      id: crypto.randomUUID(),
      component: 'terminal',
      title: `Terminal ${dock.current.panels.length + 1}`,
      renderer: 'always',
    })
  }

  useEffect(() => {
    const addTerminal = () => add()
    window.addEventListener('workspace-add-terminal', addTerminal)
    return () => window.removeEventListener('workspace-add-terminal', addTerminal)
  }, [])
  const runScript = useCallback(
    (props: { title: string; command: string; script?: string }) => {
      if (!dock.current || !ready.current) {
        pendingRuns.current.push(props)
        return
      }
      if (props.script) {
        const existing = getNpmScriptRun(props.script)
        if (existing) {
          const panel = dock.current.panels.find((item) => item.id === existing.panelId)
          if (panel) {
            panel.api.setActive()
            window.dispatchEvent(
              new CustomEvent('workspace-show-panel', { detail: 'terminal' }),
            )
            return
          }
          stopNpmScriptRun(existing.panelId)
        }
      }
      const panelId = crypto.randomUUID()
      const panel = dock.current.addPanel({
        id: panelId,
        component: 'terminal',
        title: props.title,
        renderer: 'always',
        params: {
          command: props.command,
          ...(props.script ? { script: props.script } : {}),
        },
      })
      if (props.script)
        startNpmScriptRun({ script: props.script, panelId, startedAt: Date.now() })
      panel.api.setActive()
      window.dispatchEvent(
        new CustomEvent('workspace-show-panel', { detail: 'terminal' }),
      )
    },
    [],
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
    const snapshot = { version: 1, layout: dock.current.toJSON() }
    // Commands are one-shot: do not re-run them when the layout is restored.
    for (const panel of Object.values(
      (
        snapshot.layout as {
          panels?: Record<string, { params?: Record<string, unknown> }>
        }
      ).panels ?? {},
    )) {
      if (panel.params) {
        delete panel.params.command
        delete panel.params.script
      }
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify(snapshot))
    } catch {
      /* Keep the active layout. */
    }
    void window.agentCenterDesktop
      ?.saveLayout(snapshot, 'terminal')
      .catch(() => undefined)
  }
  const closeScriptTerminals = (): void => {
    if (!dock.current) return
    for (const panel of dock.current.panels.slice()) {
      const params = panel.params as TerminalParams | undefined
      if (!params?.script) continue
      window.dispatchEvent(
        new CustomEvent('workspace-terminal-close', { detail: panel.id }),
      )
      panel.api.close()
    }
  }
  const onReady = (event: DockviewReadyEvent) => {
    dock.current = event.api
    void (async () => {
      let layout = null
      try {
        const value = localStorage.getItem(storageKey)
        if (value) layout = readWorkspaceLayout({ value: JSON.parse(value) })
      } catch {
        /* Use the default layout. */
      }
      try {
        const value = await window.agentCenterDesktop?.loadLayout('terminal')
        const saved = readWorkspaceLayout({ value })
        if (saved) layout = saved
      } catch {
        /* Use the local layout. */
      }
      if (dock.current !== event.api) return
      if (layout) {
        try {
          event.api.fromJSON(
            layout.layout as unknown as Parameters<DockviewApi['fromJSON']>[0],
          )
        } catch {
          event.api.clear()
        }
      }
      for (const panel of event.api.panels.slice()) {
        const params = panel.params as TerminalParams | undefined
        if (params?.command || params?.script) continue
        if (/^Terminal \d+$/.test(panel.title ?? '')) continue
        window.dispatchEvent(
          new CustomEvent('workspace-terminal-close', { detail: panel.id }),
        )
        panel.api.close()
      }
      if (event.api.panels.length === 0)
        event.api.addPanel({
          id: 'terminal-default',
          component: 'terminal',
          title: 'Terminal 1',
          renderer: 'always',
        })
      ready.current = true
      const pending = pendingRuns.current
      pendingRuns.current = []
      pending.forEach((run) => runScript(run))
      event.api.onDidLayoutChange(save)
      event.api.onDidRemovePanel((panel) => {
        stopNpmScriptRun(panel.id)
        if (ready.current && event.api.panels.length === 0) add()
      })
      save()
    })()
  }
  useEffect(() => {
    const run = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          title?: unknown
          command?: unknown
          script?: unknown
        }>
      ).detail
      if (typeof detail?.title !== 'string' || typeof detail.command !== 'string') return
      runScript({
        title: detail.title,
        command: detail.command,
        script: typeof detail.script === 'string' ? detail.script : undefined,
      })
    }
    window.addEventListener('workspace-terminal-run', run)
    return () => window.removeEventListener('workspace-terminal-run', run)
  }, [runScript])

  useEffect(() => {
    const generation = ++effectGeneration.current
    const finish = () => {
      closeScriptTerminals()
      save()
    }
    window.addEventListener('pagehide', finish)
    return () => {
      window.removeEventListener('pagehide', finish)
      finish()
      clearNpmScriptRuns()
      queueMicrotask(() => {
        if (effectGeneration.current !== generation) return
        ready.current = false
        dock.current = null
      })
    }
  }, [])
  return (
    <div ref={element} className='size-full min-h-0 min-w-0'>
      <AddTerminalContext.Provider value={add}>
        <DockviewReact
          className='size-full agent-center-subtabs'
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
