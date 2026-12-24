import 'dockview-react/dist/styles/dockview.css'
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react'
import {
  DockviewReact,
  themeDark,
  type DockviewApi,
  type DockviewReadyEvent,
} from 'dockview-react'
import { useDockviewTabNavigation } from '../../../../utils/navigation/useDockviewTabNavigation/useDockviewTabNavigation'
import {
  DockableWorkspacePanelContent,
  DockableWorkspaceTab,
  PanelContext,
} from './DockableWorkspacePanelContent/DockableWorkspacePanelContent'
import {
  addMissingPanels,
  removeEmptyGroups,
  restoreSavedLayout,
  syncDockPanels,
  visiblePanels,
} from './dockPanels/dockPanels'
import { useDockLayoutPersistence } from './useDockLayoutPersistence/useDockLayoutPersistence'
import { useDockShortcuts } from './useDockShortcuts/useDockShortcuts'

type PanelOptions = Parameters<DockviewApi['addPanel']>[0]
export type DockableWorkspacePanel = {
  id: string
  title: ReactNode
  label?: string
  content: ReactNode
  defaultPosition?: PanelOptions['position']
  initialHeight?: number
  initialWidth?: number
  inactive?: boolean
  scrollable?: boolean
  mountOnFirstShow?: boolean
  /** Left out of the dock, as when the project hides its tab. */
  hidden?: boolean
}
export type DockableWorkspaceProps = {
  panels: DockableWorkspacePanel[]
  storageKey: string
  className?: string
  activePanel?: string
  activePanelKey?: string
  /** Called when the user or the app brings another panel to the front. */
  onActivePanelChange?: (panelId: string) => void
  layoutVersion?: number
  startupLayout?: unknown
  layoutPending?: boolean
  migrateLayout?: (props: { api: DockviewApi }) => void
}

export default function DockableWorkspace(props: DockableWorkspaceProps) {
  const apiRef = useRef<DockviewApi | null>(null)
  const workspaceRef = useRef<HTMLDivElement | null>(null)
  const restoringRef = useRef(false)
  const listenerRef = useRef<{ dispose: () => void } | null>(null)
  const effectGeneration = useRef(0)
  const configRef = useRef(props)
  configRef.current = props
  useDockviewTabNavigation({ api: apiRef, container: workspaceRef })
  useDockShortcuts({ apiRef })
  const panels = Object.fromEntries(
    props.panels.map((panel) => {
      return [panel.id, panel]
    }),
  )
  const panelIds = JSON.stringify(
    props.panels.map((panel) => {
      return panel.id
    }),
  )
  const visibleIds = JSON.stringify(visiblePanels(props.panels).map((panel) => panel.id))
  const components = useMemo(() => {
    const ids: string[] = JSON.parse(panelIds)
    return Object.fromEntries(
      ids.map((id) => {
        return [id, DockableWorkspacePanelContent]
      }),
    )
  }, [panelIds])
  const { timerRef, lastSavedRef, flush, schedule } = useDockLayoutPersistence({
    apiRef,
    workspaceRef,
    configRef,
    restoringRef,
  })
  const onReady = useCallback(
    async (event: DockviewReadyEvent) => {
      apiRef.current = event.api
      restoringRef.current = true
      const { restored, stale } = await restoreSavedLayout({
        api: event.api,
        config: configRef.current,
        isCurrent: () => apiRef.current === event.api,
      })
      if (stale) return
      if (restored) lastSavedRef.current = ''
      addMissingPanels({ api: event.api, panels: configRef.current.panels, restored })
      removeEmptyGroups({ api: event.api })
      if (configRef.current.activePanel)
        event.api.getPanel(configRef.current.activePanel)?.api.setActive()
      restoringRef.current = false
      listenerRef.current?.dispose()
      const layoutListener = event.api.onDidLayoutChange(() => {
        window.dispatchEvent(new Event('workspace-preview-update'))
        schedule()
      })
      const activeListener = event.api.onDidActivePanelChange((change) => {
        if (change.panel && !restoringRef.current) {
          configRef.current.onActivePanelChange?.(change.panel.id)
          schedule()
        }
      })
      listenerRef.current = {
        dispose: () => {
          layoutListener.dispose()
          activeListener.dispose()
        },
      }
      schedule()
    },
    [schedule],
  )
  useEffect(() => {
    const api = apiRef.current
    if (!api || restoringRef.current) return
    syncDockPanels({ api, config: configRef.current })
  }, [visibleIds])

  useEffect(() => {
    if (!props.layoutPending) schedule()
  }, [props.layoutPending, schedule])

  useEffect(() => {
    if (props.activePanel) apiRef.current?.getPanel(props.activePanel)?.api.setActive()
  }, [props.activePanel, props.activePanelKey])
  useEffect(() => {
    const generation = ++effectGeneration.current
    const startDrag = (event: DragEvent) => {
      if (!workspaceRef.current?.contains(event.target as Node)) return
      document.body.setAttribute('data-workspace-dragging', '')
      window.dispatchEvent(new Event('workspace-preview-update'))
    }
    const endDrag = () => {
      document.body.removeAttribute('data-workspace-dragging')
      window.dispatchEvent(new Event('workspace-preview-update'))
    }
    document.addEventListener('dragstart', startDrag, true)
    document.addEventListener('dragend', endDrag, true)
    document.addEventListener('drop', endDrag, true)
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    window.addEventListener('pagehide', flush)
    window.addEventListener('beforeunload', flush)
    document.addEventListener('visibilitychange', onVisibility)
    const element = workspaceRef.current
    const observer =
      element && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(schedule)
        : null
    if (element) observer?.observe(element)
    return () => {
      document.removeEventListener('dragstart', startDrag, true)
      document.removeEventListener('dragend', endDrag, true)
      document.removeEventListener('drop', endDrag, true)
      endDrag()
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('beforeunload', flush)
      document.removeEventListener('visibilitychange', onVisibility)
      observer?.disconnect()
      flush()
      queueMicrotask(() => {
        if (effectGeneration.current !== generation) return
        listenerRef.current?.dispose()
        listenerRef.current = null
        if (timerRef.current) clearTimeout(timerRef.current)
        apiRef.current = null
      })
    }
  }, [flush, schedule])
  return (
    <div
      ref={workspaceRef}
      data-id='DockableWorkspace'
      className={props.className || 'border-border min-h-0 min-w-0 flex-1 border'}
    >
      <PanelContext.Provider value={panels}>
        <DockviewReact
          className='size-full'
          theme={themeDark}
          components={components}
          defaultTabComponent={DockableWorkspaceTab}
          defaultRenderer='always'
          disableFloatingGroups
          onReady={onReady}
        />
      </PanelContext.Provider>
    </div>
  )
}
