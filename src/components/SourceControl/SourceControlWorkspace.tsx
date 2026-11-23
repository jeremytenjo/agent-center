import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import {
  DockviewDefaultTab,
  DockviewReact,
  themeDark,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'

import { useDockviewTabNavigation } from '../../hooks/useDockviewTabNavigation/useDockviewTabNavigation'

export type SourceControlWorkspacePanel = {
  id: string
  title: string
  tooltip: string
  closable: boolean
  content: ReactNode
}

const changesPanelId = 'changes'

const PanelContext = createContext<Record<string, SourceControlWorkspacePanel>>({})

function WorkspacePanel(props: IDockviewPanelProps) {
  const panels = useContext(PanelContext)
  return (
    <div className='flex h-full min-h-0 min-w-0 flex-col overflow-hidden'>
      {panels[props.api.id]?.content}
    </div>
  )
}

function WorkspaceTab(props: IDockviewPanelHeaderProps) {
  const panels = useContext(PanelContext)
  const panel = panels[props.api.id]
  return (
    <div className='flex min-w-0 items-center' title={panel?.tooltip ?? panel?.title}>
      <DockviewDefaultTab
        api={props.api}
        containerApi={props.containerApi}
        params={props.params}
        tabLocation={props.tabLocation}
        hideClose={panel ? !panel.closable : false}
      />
    </div>
  )
}

const components = { panel: WorkspacePanel }

function addWorkspacePanel(props: {
  api: DockviewApi
  panel: SourceControlWorkspacePanel
  activeId: string
  referencePanel?: string
}): void {
  const reference =
    props.referencePanel && props.api.getPanel(props.referencePanel)
      ? props.referencePanel
      : undefined
  props.api.addPanel({
    id: props.panel.id,
    component: 'panel',
    title: props.panel.title,
    renderer: 'always',
    inactive: props.panel.id !== props.activeId,
    ...(reference
      ? { position: { referencePanel: reference, direction: 'within' as const } }
      : {}),
  })
}

export function SourceControlWorkspace(props: {
  panels: SourceControlWorkspacePanel[]
  activeId: string
  onActiveChange: (id: string) => void
  onClose: (id: string) => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const dock = useRef<DockviewApi | null>(null)
  const ready = useRef(false)
  const disposables = useRef<{ dispose: () => void }[]>([])
  const effectGeneration = useRef(0)
  const panelsRef = useRef(props.panels)
  panelsRef.current = props.panels
  const activeRef = useRef(props.activeId)
  activeRef.current = props.activeId
  const onActiveChangeRef = useRef(props.onActiveChange)
  onActiveChangeRef.current = props.onActiveChange
  const onCloseRef = useRef(props.onClose)
  onCloseRef.current = props.onClose
  useDockviewTabNavigation({ api: dock, container })
  const panelMap = Object.fromEntries(props.panels.map((panel) => [panel.id, panel]))
  const panelIds = props.panels.map((panel) => panel.id).join('\u0000')

  const onReady = (event: DockviewReadyEvent): void => {
    dock.current = event.api
    const changes = panelsRef.current.find((panel) => panel.id === changesPanelId)
    if (changes)
      addWorkspacePanel({
        api: event.api,
        panel: changes,
        activeId: activeRef.current,
      })
    panelsRef.current
      .filter((panel) => panel.id !== changesPanelId)
      .forEach((panel) =>
        addWorkspacePanel({
          api: event.api,
          panel,
          activeId: activeRef.current,
          ...(changes ? { referencePanel: changes.id } : {}),
        }),
      )
    ready.current = true
    disposables.current.forEach((disposable) => disposable.dispose())
    disposables.current = [
      event.api.onDidActivePanelChange((active) => {
        if (!active.panel || active.panel.id === activeRef.current) return
        onActiveChangeRef.current(active.panel.id)
      }),
      event.api.onDidRemovePanel((panel) => {
        if (panel.id === changesPanelId) return
        onCloseRef.current(panel.id)
      }),
    ]
    if (event.api.activePanel?.id !== activeRef.current)
      event.api.getPanel(activeRef.current)?.api.setActive()
  }

  useEffect(() => {
    const api = dock.current
    if (!api || !ready.current) return
    const ids = new Set(panelsRef.current.map((panel) => panel.id))
    api.panels.filter((panel) => !ids.has(panel.id)).forEach((panel) => panel.api.close())
    const reference = api.activeGroup?.activePanel?.id ?? changesPanelId
    panelsRef.current
      .filter((panel) => !api.getPanel(panel.id))
      .forEach((panel) =>
        addWorkspacePanel({
          api,
          panel,
          activeId: activeRef.current,
          referencePanel: reference,
        }),
      )
  }, [panelIds])

  useEffect(() => {
    const api = dock.current
    if (!api || !ready.current) return
    if (api.activePanel?.id === props.activeId) return
    api.getPanel(props.activeId)?.api.setActive()
  }, [panelIds, props.activeId])

  useEffect(() => {
    const generation = ++effectGeneration.current
    return () => {
      // StrictMode replays effects without remounting DockviewReact. Keep the
      // live dock and its subscriptions unless this is a real unmount.
      queueMicrotask(() => {
        if (effectGeneration.current !== generation) return
        ready.current = false
        disposables.current.forEach((disposable) => disposable.dispose())
        disposables.current = []
        dock.current = null
      })
    }
  }, [])

  return (
    <div ref={container} className='size-full min-h-0 min-w-0 overflow-hidden'>
      <PanelContext.Provider value={panelMap}>
        <DockviewReact
          className='size-full agent-center-subtabs'
          theme={themeDark}
          components={components}
          defaultTabComponent={WorkspaceTab}
          defaultRenderer='always'
          disableFloatingGroups
          onReady={onReady}
        />
      </PanelContext.Provider>
    </div>
  )
}
