import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { PanelRightIcon } from 'lucide-react'
import {
  DockviewReact,
  themeDark,
  type DockviewApi,
  type DockviewReadyEvent,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'
import removeEmptyDockGroups from './removeEmptyGroups'
import { loadDockableWorkspaceLayout, saveDockableWorkspaceLayout } from './layoutStorage'
import { cn } from '../../lib/utils'

type RailGroup = DockviewApi['groups'][number]
type RightRailState = {
  groupId: string
  top: number
  right: number
  width: number
  height: number
  panels: { id: string; label: string; icon: ReactNode }[]
}

const RIGHT_RAIL_WIDTH = 44
const RIGHT_RAIL_TRIGGER = 80
const RIGHT_RAIL_CLASS = 'agent-center-right-rail-collapsed'

type PanelOptions = Parameters<DockviewApi['addPanel']>[0]
export type DockableWorkspacePanel = {
  id: string
  title: ReactNode
  label?: string
  railIcon?: ReactNode
  content: ReactNode
  defaultPosition?: PanelOptions['position']
  initialHeight?: number
  initialWidth?: number
  inactive?: boolean
}
export type DockableWorkspaceProps = {
  panels: DockableWorkspacePanel[]
  storageKey: string
  className?: string
  rightRailPanelIds?: string[]
}

const PanelContext = createContext<Record<string, DockableWorkspacePanel>>({})
function DockableWorkspacePanelContent(props: IDockviewPanelProps) {
  const panels = useContext(PanelContext)
  const [visible, setVisible] = useState(props.api.isVisible)
  useEffect(() => {
    setVisible(props.api.isVisible)
    const subscription = props.api.onDidVisibilityChange((event) =>
      setVisible(event.isVisible),
    )
    return () => subscription.dispose()
  }, [props.api])
  return (
    <div
      data-id='DockableWorkspacePanelContent'
      hidden={!visible}
      className='@container h-full min-h-0 min-w-0 overflow-auto'
    >
      {panels[props.api.id]?.content}
    </div>
  )
}
function DockableWorkspaceTab(props: IDockviewPanelHeaderProps) {
  const panels = useContext(PanelContext)
  const panel = panels[props.api.id]
  return (
    <div
      className='dv-default-tab'
      title={
        panel?.label ?? (typeof panel?.title === 'string' ? panel.title : props.api.id)
      }
    >
      <span className='dv-default-tab-content'>{panel?.title ?? props.api.id}</span>
    </div>
  )
}

export default function DockableWorkspace(props: DockableWorkspaceProps) {
  const apiRef = useRef<DockviewApi | null>(null)
  const workspaceRef = useRef<HTMLDivElement | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const restoringRef = useRef(false)
  const persistingRef = useRef(false)
  const lastSavedRef = useRef('')
  const listenerRef = useRef<{ dispose: () => void } | null>(null)
  const effectGeneration = useRef(0)
  const configRef = useRef(props)
  configRef.current = props
  const [rightRail, setRightRail] = useState<RightRailState | null>(null)
  const railGroupRef = useRef<{
    group: RailGroup
    collapsedWidth: number
    minimumWidth: number
  } | null>(null)
  const railTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastRightWidthRef = useRef(0)
  const sashDraggingRef = useRef(false)
  const panels = Object.fromEntries(
    props.panels.map((panel) => {
      return [panel.id, panel]
    }),
  )
  const panelIds = JSON.stringify([
    ...props.panels.map((panel) => {
      return panel.id
    }),
  ])
  const components = useMemo(() => {
    const ids: string[] = JSON.parse(panelIds)
    return Object.fromEntries(
      ids.map((id) => {
        return [id, DockableWorkspacePanelContent]
      }),
    )
  }, [panelIds])

  const removeEmptyGroups = useCallback(() => {
    const api = apiRef.current
    if (!api) return
    removeEmptyDockGroups({
      groups: api.groups,
      removeGroup: (group) => {
        api.removeGroup(group)
      },
    })
  }, [])
  const findRightRailGroup = useCallback((): RailGroup | null => {
    const api = apiRef.current
    const root = workspaceRef.current
    const ids = configRef.current.rightRailPanelIds
    if (!api || !root || !ids?.length) return null
    const rootRect = root.getBoundingClientRect()
    const candidates = api.groups.filter((group) => {
      const panelIds = group.panels.map((panel) => panel.id)
      return (
        panelIds.some((id) => ids.includes(id)) &&
        !panelIds.includes('main') &&
        !panelIds.includes('agents')
      )
    })
    const group = candidates.sort(
      (left, right) =>
        right.element.getBoundingClientRect().right -
        left.element.getBoundingClientRect().right,
    )[0]
    if (!group) return null
    const rect = group.element.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) return null
    if (rootRect.right - rect.right > 24) return null
    return group
  }, [])

  const measureRightRail = useCallback((group: RailGroup): void => {
    const root = workspaceRef.current
    if (!root) return
    const rootRect = root.getBoundingClientRect()
    const rect = group.element.getBoundingClientRect()
    setRightRail({
      groupId: group.id,
      top: Math.max(0, rect.top - rootRect.top),
      right: Math.max(0, rootRect.right - rect.right),
      width: Math.max(RIGHT_RAIL_WIDTH, rect.width),
      height: Math.max(1, rect.height),
      panels: group.panels.map((panel) => {
        const config = configRef.current.panels.find((item) => item.id === panel.id)
        return {
          id: panel.id,
          label: config?.label ?? panel.id,
          icon: config?.railIcon ?? (
            <PanelRightIcon aria-hidden='true' className='size-4' />
          ),
        }
      }),
    })
  }, [])

  const releaseRightRail = useCallback((width?: number): void => {
    const current = railGroupRef.current
    if (current) {
      current.group.element.classList.remove(RIGHT_RAIL_CLASS)
      current.group.api.setConstraints({ minimumWidth: current.minimumWidth })
    }
    railGroupRef.current = null
    setRightRail(null)
    if (width && width > 0) lastRightWidthRef.current = width
  }, [])

  const collapseRightRail = useCallback(
    (group: RailGroup, width: number): void => {
      if (width > RIGHT_RAIL_TRIGGER) lastRightWidthRef.current = width
      const minimumWidth = group.minimumWidth
      group.element.classList.add(RIGHT_RAIL_CLASS)
      group.api.setConstraints({ minimumWidth: RIGHT_RAIL_WIDTH })
      group.api.setSize({ width: RIGHT_RAIL_WIDTH })
      railGroupRef.current = {
        group,
        collapsedWidth: RIGHT_RAIL_WIDTH,
        minimumWidth,
      }
      requestAnimationFrame(() => {
        if (railGroupRef.current?.group !== group) return
        const rect = group.element.getBoundingClientRect()
        railGroupRef.current = {
          group,
          collapsedWidth: rect.width,
          minimumWidth,
        }
        measureRightRail(group)
      })
    },
    [measureRightRail],
  )

  const checkRightRail = useCallback((): void => {
    if (restoringRef.current || sashDraggingRef.current) return
    const group = findRightRailGroup()
    if (!group) {
      releaseRightRail()
      return
    }
    const width = group.element.getBoundingClientRect().width
    const current = railGroupRef.current
    if (current?.group === group) {
      if (width > current.collapsedWidth + 24) {
        releaseRightRail(width)
        return
      }
      measureRightRail(group)
      return
    }
    if (width <= 0) return
    const trigger = Math.max(RIGHT_RAIL_TRIGGER, group.minimumWidth + 24)
    if (width <= trigger) {
      collapseRightRail(group, width)
      return
    }
    lastRightWidthRef.current = width
    setRightRail(null)
  }, [collapseRightRail, findRightRailGroup, measureRightRail, releaseRightRail])

  const scheduleRightRail = useCallback((): void => {
    if (railTimerRef.current) clearTimeout(railTimerRef.current)
    railTimerRef.current = setTimeout(() => {
      railTimerRef.current = null
      checkRightRail()
    }, 140)
  }, [checkRightRail])

  const expandRightRail = useCallback(
    (panelId: string): void => {
      const current = railGroupRef.current
      if (!current) return
      const group = current.group
      const width = lastRightWidthRef.current > 120 ? lastRightWidthRef.current : 300
      group.element.classList.remove(RIGHT_RAIL_CLASS)
      railGroupRef.current = null
      setRightRail(null)
      group.api.setSize({ width })
      apiRef.current?.getPanel(panelId)?.api.setActive()
      scheduleRightRail()
    },
    [scheduleRightRail],
  )

  const persist = useCallback(() => {
    const api = apiRef.current
    if (!api) return
    if (restoringRef.current) return
    if (persistingRef.current) return
    if (api.panels.length !== configRef.current.panels.length) return
    persistingRef.current = true
    try {
      removeEmptyGroups()
      const layout = api.toJSON()
      const serialized = JSON.stringify(layout)
      if (serialized === lastSavedRef.current) return
      const result = saveDockableWorkspaceLayout({
        layout,
        storageKey: configRef.current.storageKey,
        width: workspaceRef.current?.clientWidth,
        height: workspaceRef.current?.clientHeight,
      })
      if (result.saved) {
        lastSavedRef.current = serialized
        void window.agentCenterDesktop
          ?.saveLayout(layout, 'sections')
          .catch(() => undefined)
      }
    } catch {
      /* Keep the layout for this session. */
    } finally {
      persistingRef.current = false
    }
  }, [removeEmptyGroups])
  const flush = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
    persist()
  }, [persist])
  const schedule = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      persist()
    }, 200)
  }, [persist])
  const onReady = useCallback(
    async (event: DockviewReadyEvent) => {
      apiRef.current = event.api
      restoringRef.current = true
      let restored = false
      try {
        const local = loadDockableWorkspaceLayout({
          storageKey: configRef.current.storageKey,
        }).layout
        let saved = local
        if (window.agentCenterDesktop) {
          try {
            const stored = await window.agentCenterDesktop.loadLayout('sections')
            if (apiRef.current !== event.api) return
            if (stored) saved = stored as typeof local
          } catch {
            /* Use the local copy. */
          }
        }
        if (saved) {
          event.api.fromJSON(saved as unknown as Parameters<DockviewApi['fromJSON']>[0])
          restored = true
          lastSavedRef.current = ''
        }
      } catch {
        event.api.clear()
      }
      const ids = event.api.panels.map((panel) => {
        return panel.id
      })
      const valid =
        restored &&
        ids.length === configRef.current.panels.length &&
        configRef.current.panels.every((panel) => {
          return ids.includes(panel.id)
        })
      if (!valid) {
        event.api.clear()
        configRef.current.panels.forEach((panel) => {
          event.api.addPanel({
            id: panel.id,
            component: panel.id,
            title:
              panel.label ?? (typeof panel.title === 'string' ? panel.title : panel.id),
            position: panel.defaultPosition,
            initialHeight: panel.initialHeight,
            initialWidth: panel.initialWidth,
            inactive: panel.inactive,
            renderer: 'always',
          })
        })
      }
      removeEmptyGroups()
      restoringRef.current = false
      listenerRef.current?.dispose()
      listenerRef.current = event.api.onDidLayoutChange(() => {
        window.dispatchEvent(new Event('workspace-preview-update'))
        schedule()
        scheduleRightRail()
      })
      schedule()
      scheduleRightRail()
    },
    [removeEmptyGroups, schedule, scheduleRightRail],
  )
  useEffect(() => {
    const show = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail
      if (typeof detail !== 'string') return
      const panel = apiRef.current?.getPanel(detail)
      if (!panel) return
      panel.api.setActive()
    }
    window.addEventListener('workspace-show-panel', show)
    return () => window.removeEventListener('workspace-show-panel', show)
  }, [])
  useEffect(() => {
    const generation = ++effectGeneration.current
    const refresh = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== 'r' ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey
      )
        return
      event.preventDefault()
      event.stopPropagation()
      if (apiRef.current?.activePanel?.id === 'main')
        window.dispatchEvent(new Event('workspace-refresh-focused-preview'))
    }
    window.addEventListener('keydown', refresh, true)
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
    const pointerDown = (event: PointerEvent) => {
      if ((event.target as Element | null)?.closest('.dv-sash'))
        sashDraggingRef.current = true
    }
    const pointerUp = () => {
      sashDraggingRef.current = false
      scheduleRightRail()
    }
    window.addEventListener('pointerdown', pointerDown, true)
    window.addEventListener('pointerup', pointerUp)
    window.addEventListener('pointercancel', pointerUp)
    const element = workspaceRef.current
    const observer =
      element && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            schedule()
            scheduleRightRail()
          })
        : null
    if (element) observer?.observe(element)
    return () => {
      window.removeEventListener('keydown', refresh, true)
      document.removeEventListener('dragstart', startDrag, true)
      document.removeEventListener('dragend', endDrag, true)
      document.removeEventListener('drop', endDrag, true)
      endDrag()
      window.removeEventListener('pagehide', flush)
      window.removeEventListener('beforeunload', flush)
      window.removeEventListener('pointerdown', pointerDown, true)
      window.removeEventListener('pointerup', pointerUp)
      window.removeEventListener('pointercancel', pointerUp)
      document.removeEventListener('visibilitychange', onVisibility)
      observer?.disconnect()
      if (railTimerRef.current) clearTimeout(railTimerRef.current)
      if (railGroupRef.current)
        railGroupRef.current.group.element.classList.remove(RIGHT_RAIL_CLASS)
      flush()
      queueMicrotask(() => {
        if (effectGeneration.current !== generation) return
        listenerRef.current?.dispose()
        listenerRef.current = null
        if (timerRef.current) clearTimeout(timerRef.current)
        apiRef.current = null
      })
    }
  }, [flush, schedule, scheduleRightRail])
  return (
    <div
      ref={workspaceRef}
      data-id='DockableWorkspace'
      className={cn(
        'relative',
        props.className || 'border-border min-h-0 min-w-0 flex-1 border',
      )}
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
      {rightRail ? (
        <div
          role='toolbar'
          aria-label='Collapsed right panels'
          className='absolute z-20 flex flex-col items-center gap-1 overflow-hidden border-l border-border bg-background py-2'
          style={{
            top: rightRail.top,
            right: rightRail.right,
            width: rightRail.width,
            height: rightRail.height,
          }}
        >
          {rightRail.panels.map((panel) => (
            <button
              key={panel.id}
              type='button'
              className='flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none'
              title={panel.label}
              aria-label={panel.label}
              onClick={() => expandRightRail(panel.id)}
            >
              {panel.icon}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
