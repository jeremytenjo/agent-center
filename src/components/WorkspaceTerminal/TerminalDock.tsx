import { createContext, useContext, useEffect, useRef } from 'react'
import {
  DockviewDefaultTab,
  DockviewReact,
  themeDark,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from 'dockview-react'
import { PlusIcon } from 'lucide-react'
import { Button } from '../ui/button'
import { WorkspaceTerminal } from './WorkspaceTerminal'
import { readWorkspaceLayout } from '../../pages/WorkspacePage/utils/workspaceLayout'

const storageKey = 'agent-center-terminal-layout-v1'
const AddTerminalContext = createContext<() => void>(() => {})

function TerminalPanel(props: IDockviewPanelProps) {
  return <WorkspaceTerminal sessionKey={props.api.id} />
}

function TerminalTab(props: IDockviewPanelHeaderProps) {
  return (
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
  )
}

function AddTerminalAction() {
  const add = useContext(AddTerminalContext)
  return (
    <Button
      variant='ghost'
      size='icon-sm'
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
  const add = () => {
    if (!dock.current || !ready.current) return
    dock.current.addPanel({
      id: crypto.randomUUID(),
      component: 'terminal',
      title: `Terminal ${dock.current.panels.length + 1}`,
      renderer: 'always',
    })
  }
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
    try {
      localStorage.setItem(storageKey, JSON.stringify(snapshot))
    } catch {
      /* Keep the active layout. */
    }
    void window.agentCenterDesktop
      ?.saveLayout(snapshot, 'terminal')
      .catch(() => undefined)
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
      if (event.api.panels.length === 0)
        event.api.addPanel({
          id: 'terminal-default',
          component: 'terminal',
          title: 'Terminal 1',
          renderer: 'always',
        })
      ready.current = true
      event.api.onDidLayoutChange(save)
      event.api.onDidRemovePanel(() => {
        if (ready.current && event.api.panels.length === 0) add()
      })
      save()
    })()
  }
  useEffect(() => {
    const generation = ++effectGeneration.current
    window.addEventListener('pagehide', save)
    return () => {
      window.removeEventListener('pagehide', save)
      save()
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
          className='size-full'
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
