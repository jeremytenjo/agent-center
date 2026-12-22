import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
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
import { TabAccessibleNameContext } from '@agent-center/utils/lib/tabAccessibleName/tabAccessibleName'
import { loadDockableWorkspaceLayout, saveDockableWorkspaceLayout } from './layoutStorage'
import { cn } from 'cn'
import { Skeleton } from '@agent-center/components/ui/skeleton'
import { useDockviewTabNavigation } from '@agent-center/utils/navigation/useDockviewTabNavigation/useDockviewTabNavigation'
import { desktopBridge } from '@agent-center/utils/host/host/host'
import {
  requestCloseTab,
  requestNewTab,
} from '@agent-center/modules/browser/lib/browserNewTab/browserNewTab'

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

function visiblePanels(panels: DockableWorkspacePanel[]) {
  return panels.filter((panel) => !panel.hidden)
}

const PanelVisibility = createContext(true)
export function useDockPanelVisibility() {
  return useContext(PanelVisibility)
}

const PanelContext = createContext<Record<string, DockableWorkspacePanel>>({})
function DockableWorkspacePanelContent(props: IDockviewPanelProps) {
  const panels = useContext(PanelContext)
  const [visible, setVisible] = useState(props.api.isVisible)
  const [shown, setShown] = useState(props.api.isVisible)
  const panel = panels[props.api.id]
  useEffect(() => {
    const updateVisibility = (isVisible: boolean) => {
      setVisible(isVisible)
      if (isVisible) setShown(true)
    }
    updateVisibility(props.api.isVisible)
    const subscription = props.api.onDidVisibilityChange((event) =>
      updateVisibility(event.isVisible),
    )
    return () => subscription.dispose()
  }, [props.api])
  return (
    <div
      data-id='DockableWorkspacePanelContent'
      hidden={!visible}
      className={cn(
        '@container h-full min-h-0 min-w-0',
        panels[props.api.id]?.scrollable === false ? 'overflow-hidden' : 'overflow-auto',
      )}
    >
      <PanelVisibility.Provider value={visible}>
        {(!panel?.mountOnFirstShow || visible || shown) && (
          <Suspense
            fallback={
              <div
                role='status'
                aria-label='Loading panel'
                className='flex h-full flex-col gap-3 p-4'
              >
                <div className='flex shrink-0 items-center justify-between gap-2'>
                  <Skeleton className='h-7 w-40 rounded-md' />
                  <Skeleton className='h-7 w-24 rounded-md' />
                </div>
                <div className='flex min-h-0 flex-1 flex-col gap-2.5'>
                  <Skeleton className='h-4 w-3/4' />
                  <Skeleton className='h-4 w-1/2' />
                  <Skeleton className='min-h-0 w-full flex-1 rounded-xl' />
                </div>
              </div>
            }
          >
            {panel?.content}
          </Suspense>
        )}
      </PanelVisibility.Provider>
    </div>
  )
}
function DockableWorkspaceTab(props: IDockviewPanelHeaderProps) {
  const panels = useContext(PanelContext)
  const panel = panels[props.api.id]
  const label =
    panel?.label ?? (typeof panel?.title === 'string' ? panel.title : props.api.id)
  const { api } = props
  const setName = useCallback(
    (name: string | null) => {
      const next = name ?? label
      if (api.title !== next) api.setTitle(next)
    },
    [api, label],
  )
  return (
    <div className='dv-default-tab' title={label}>
      <TabAccessibleNameContext.Provider value={setName}>
        <span className='dv-default-tab-content'>{panel?.title ?? props.api.id}</span>
      </TabAccessibleNameContext.Provider>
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
  useDockviewTabNavigation({ api: apiRef, container: workspaceRef })
  const closeRequestAt = useRef(0)
  const closeActiveTab = useCallback((request?: { previewId?: string }) => {
    const now = Date.now()
    if (now - closeRequestAt.current < 80) return
    closeRequestAt.current = now
    const active = apiRef.current?.activePanel?.id
    const focused = document.activeElement
    if (focused instanceof Element && focused.closest('[data-source-control-modal]'))
      return
    const sourceControlFocused =
      focused instanceof Element && Boolean(focused.closest('[data-source-control]'))
    if (active === 'source-code' || sourceControlFocused) {
      window.dispatchEvent(new Event('source-control-close-active-tab'))
      return
    }
    if (active === 'main') requestCloseTab({ previewId: request?.previewId })
    else if (active === 'terminal')
      window.dispatchEvent(new Event('workspace-close-active-terminal-tab'))
  }, [])
  const cycleFocusedTabs = useCallback((cycle: { direction: 'next' | 'previous' }) => {
    window.dispatchEvent(
      new CustomEvent('workspace-cycle-inner-tab', {
        detail: { direction: cycle.direction },
        cancelable: true,
      }),
    )
  }, [])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key !== 'Tab' || event.defaultPrevented || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      cycleFocusedTabs({
        direction: event.shiftKey ? 'previous' : 'next',
      })
    }
    const unsubscribe = desktopBridge()?.onPreviewCycleSectionTab?.((direction) =>
      cycleFocusedTabs({ direction }),
    )
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      unsubscribe?.()
    }
  }, [cycleFocusedTabs])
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

  const addPanel = useCallback((api: DockviewApi, panel: DockableWorkspacePanel) => {
    api.addPanel({
      id: panel.id,
      component: panel.id,
      title: panel.label ?? (typeof panel.title === 'string' ? panel.title : panel.id),
      position: panel.defaultPosition,
      initialHeight: panel.initialHeight,
      initialWidth: panel.initialWidth,
      inactive: panel.inactive,
      renderer: 'always',
    })
  }, [])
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
  const persist = useCallback(() => {
    const api = apiRef.current
    if (!api) return
    if (restoringRef.current) return
    if (persistingRef.current || configRef.current.layoutPending) return
    if (api.panels.length !== visiblePanels(configRef.current.panels).length) return
    persistingRef.current = true
    try {
      removeEmptyGroups()
      const layout = {
        ...api.toJSON(),
        layoutVersion: configRef.current.layoutVersion,
      }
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
        void desktopBridge()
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
        let saved =
          configRef.current.startupLayout === undefined
            ? local
            : ((configRef.current.startupLayout as typeof local) ?? local)
        const bridge = desktopBridge()
        if (configRef.current.startupLayout === undefined && bridge) {
          try {
            const stored = await bridge.loadLayout('sections')
            if (apiRef.current !== event.api) return
            if (stored) saved = stored as typeof local
          } catch {
            /* Use the local copy. */
          }
        }
        if (saved) {
          event.api.fromJSON(saved as unknown as Parameters<DockviewApi['fromJSON']>[0])
          if (saved.layoutVersion !== configRef.current.layoutVersion)
            configRef.current.migrateLayout?.({ api: event.api })
          restored = true
          lastSavedRef.current = ''
          configRef.current.panels
            .filter((panel) => panel.hidden)
            .forEach((panel) => {
              const hidden = event.api.getPanel(panel.id)
              if (hidden) event.api.removePanel(hidden)
            })
        }
      } catch {
        event.api.clear()
      }
      const ids = event.api.panels.map((panel) => {
        return panel.id
      })
      const valid =
        restored &&
        ids.every((id) => configRef.current.panels.some((panel) => panel.id === id))
      if (!valid) {
        event.api.clear()
        visiblePanels(configRef.current.panels).forEach((panel) => {
          addPanel(event.api, panel)
        })
      } else {
        visiblePanels(configRef.current.panels)
          .filter((panel) => !ids.includes(panel.id))
          .forEach((panel) => {
            addPanel(event.api, panel)
          })
      }
      removeEmptyGroups()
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
    [addPanel, removeEmptyGroups, schedule],
  )
  useEffect(() => {
    const api = apiRef.current
    if (!api || restoringRef.current) return
    const wanted = new Set(
      visiblePanels(configRef.current.panels).map((panel) => {
        return panel.id
      }),
    )
    api.panels
      .filter((panel) => !wanted.has(panel.id))
      .forEach((panel) => api.removePanel(panel))
    removeEmptyGroups()
    const present = new Set(
      api.panels.map((panel) => {
        return panel.id
      }),
    )
    visiblePanels(configRef.current.panels)
      .filter((panel) => !present.has(panel.id))
      .forEach((panel) => addPanel(api, panel))
    if (configRef.current.activePanel) {
      const active = api.getPanel(configRef.current.activePanel)
      if (active && api.activePanel?.id !== active.id) active.api.setActive()
    }
  }, [addPanel, visibleIds, removeEmptyGroups])

  useEffect(() => {
    if (!props.layoutPending) schedule()
  }, [props.layoutPending, schedule])

  useEffect(() => {
    if (props.activePanel) apiRef.current?.getPanel(props.activePanel)?.api.setActive()
  }, [props.activePanel, props.activePanelKey])
  useEffect(() => {
    const bridge = desktopBridge()
    if (!bridge) return
    const unsubscribeNewTab = bridge.onPreviewNewTabRequest?.((request) => {
      if (apiRef.current?.activePanel?.id !== 'main') return
      // The preview id says which split the shortcut came from.
      requestNewTab({ previewId: request?.id })
    })
    const unsubscribeCloseTab = bridge.onPreviewCloseTabRequest?.((request) => {
      if (apiRef.current?.activePanel?.id !== 'main') return
      closeActiveTab({ previewId: request?.id })
    })
    const unsubscribeReopenTab = bridge.onPreviewReopenTab?.(() => {
      if (apiRef.current?.activePanel?.id !== 'main') return
      window.dispatchEvent(new Event('workspace-reopen-closed-tab'))
    })
    const unsubscribeCloseActive = bridge.onCloseActiveTab?.(() => closeActiveTab())
    return () => {
      unsubscribeNewTab?.()
      unsubscribeCloseTab?.()
      unsubscribeReopenTab?.()
      unsubscribeCloseActive?.()
    }
  }, [])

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
    const newTab = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      if (event.key.toLowerCase() !== 't') return
      const active = apiRef.current?.activePanel?.id
      if (active !== 'main' && active !== 'terminal') return
      event.preventDefault()
      event.stopPropagation()
      if (active === 'terminal') {
        window.dispatchEvent(new Event('workspace-add-terminal'))
        return
      }
      window.dispatchEvent(new Event('workspace-add-website'))
    }
    const closeTab = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      if (event.key.toLowerCase() !== 'w') return
      event.preventDefault()
      event.stopPropagation()
      closeActiveTab()
    }
    window.addEventListener('keydown', refresh, true)
    window.addEventListener('keydown', newTab, true)
    window.addEventListener('keydown', closeTab, true)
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
      window.removeEventListener('keydown', refresh, true)
      window.removeEventListener('keydown', newTab, true)
      window.removeEventListener('keydown', closeTab, true)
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
