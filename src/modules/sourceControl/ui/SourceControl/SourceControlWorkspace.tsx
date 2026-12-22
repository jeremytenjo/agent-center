import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import {
  DockviewReact,
  themeDark,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'
import { cn } from 'cn'
import { panelTabsClassName } from '@agent-center/components/ui/PanelTab/PanelTab'
import { PanelTab } from '@agent-center/components/ui/PanelTab/DockPanelTab/DockPanelTab'

import { useDockviewTabNavigation } from '@agent-center/utils/navigation/useDockviewTabNavigation/useDockviewTabNavigation'
import { useDockTabCycle } from '@agent-center/utils/navigation/useDockTabCycle/useDockTabCycle'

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
    <PanelTab
      tab={props}
      tooltip={panel?.tooltip ?? panel?.title}
      hideClose={panel ? !panel.closable : false}
    />
  )
}

const components = { panel: WorkspacePanel }

type PanelPosition = {
  referencePanel: string
  direction: 'within' | 'left' | 'right' | 'above' | 'below'
}

function addWorkspacePanel(props: {
  api: DockviewApi
  panel: SourceControlWorkspacePanel
  activeId: string
  position?: PanelPosition
}) {
  return props.api.addPanel({
    id: props.panel.id,
    component: 'panel',
    title: props.panel.title,
    renderer: 'always',
    inactive: props.panel.id !== props.activeId,
    ...(props.position ? { position: props.position } : {}),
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
  useDockTabCycle({ api: dock, container })
  const disposables = useRef<{ dispose: () => void }[]>([])
  const effectGeneration = useRef(0)
  const lastPreviewId = useRef<string | null>(null)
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

  const placementFor = (
    api: DockviewApi,
    panel: SourceControlWorkspacePanel,
  ): PanelPosition | undefined => {
    if (panel.id === changesPanelId) return undefined
    const activePanel = api.activeGroup?.activePanel
    if (activePanel && activePanel.id !== changesPanelId)
      return { referencePanel: activePanel.id, direction: 'within' }
    const lastPreview = lastPreviewId.current
      ? api.getPanel(lastPreviewId.current)
      : undefined
    if (lastPreview) return { referencePanel: lastPreview.id, direction: 'within' }
    const preview = api.panels.find((candidate) => candidate.id !== changesPanelId)
    if (preview) return { referencePanel: preview.id, direction: 'within' }
    return { referencePanel: changesPanelId, direction: 'right' }
  }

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
      .forEach((panel) => {
        const added = addWorkspacePanel({
          api: event.api,
          panel,
          activeId: activeRef.current,
          position: placementFor(event.api, panel),
        })
        lastPreviewId.current = added.id
      })
    ready.current = true
    disposables.current.forEach((disposable) => disposable.dispose())
    disposables.current = [
      event.api.onDidActivePanelChange((active) => {
        if (!active.panel || active.panel.id === activeRef.current) return
        if (active.panel.id !== changesPanelId) lastPreviewId.current = active.panel.id
        onActiveChangeRef.current(active.panel.id)
      }),
      event.api.onDidRemovePanel((panel) => {
        if (panel.id === changesPanelId) return
        if (panel.id === lastPreviewId.current) lastPreviewId.current = null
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
    panelsRef.current
      .filter((panel) => !api.getPanel(panel.id))
      .forEach((panel) => {
        const added = addWorkspacePanel({
          api,
          panel,
          activeId: activeRef.current,
          position: placementFor(api, panel),
        })
        if (added.id !== changesPanelId) lastPreviewId.current = added.id
      })
  }, [panelIds])

  useEffect(() => {
    const api = dock.current
    if (!api || !ready.current) return
    if (api.activePanel?.id === props.activeId) return
    api.getPanel(props.activeId)?.api.setActive()
  }, [panelIds, props.activeId])

  useEffect(() => {
    const closeActiveTab = (): void => {
      const api = dock.current
      if (!api || !ready.current) return
      const active = api.activePanel
      const target =
        active && active.id !== changesPanelId
          ? active
          : lastPreviewId.current
            ? api.getPanel(lastPreviewId.current)
            : undefined
      target?.api.close()
    }
    window.addEventListener('source-control-close-active-tab', closeActiveTab)
    return () =>
      window.removeEventListener('source-control-close-active-tab', closeActiveTab)
  }, [])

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
          className={cn('size-full', panelTabsClassName)}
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
