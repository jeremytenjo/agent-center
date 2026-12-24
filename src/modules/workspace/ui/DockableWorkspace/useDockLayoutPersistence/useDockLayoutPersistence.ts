import { useCallback, useRef, type RefObject } from 'react'
import type { DockviewApi } from 'dockview-react'
import { saveDockableWorkspaceLayout } from '../layoutStorage'
import { desktopBridge } from '../../../../../utils/host/host/host'
import { removeEmptyGroups, visiblePanels } from '../dockPanels/dockPanels'
import type { DockableWorkspaceProps } from '../DockableWorkspace'

/** Saves the layout after changes settle, locally and to the desktop host. */
export function useDockLayoutPersistence(props: {
  apiRef: RefObject<DockviewApi | null>
  workspaceRef: RefObject<HTMLDivElement | null>
  configRef: RefObject<DockableWorkspaceProps>
  restoringRef: RefObject<boolean>
}) {
  const { apiRef, workspaceRef, configRef, restoringRef } = props
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const persistingRef = useRef(false)
  const lastSavedRef = useRef('')
  const persist = useCallback(() => {
    const api = apiRef.current
    if (!api) return
    if (restoringRef.current) return
    if (persistingRef.current || configRef.current.layoutPending) return
    if (api.panels.length !== visiblePanels(configRef.current.panels).length) return
    persistingRef.current = true
    try {
      removeEmptyGroups({ api })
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
  }, [])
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
  return { timerRef, lastSavedRef, flush, schedule }
}
