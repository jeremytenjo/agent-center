import { useEffect, type RefObject } from 'react'
import type { DockviewApi } from 'dockview-react'

import { cyclePanelIndex } from '../../lib/cyclePanelIndex/cyclePanelIndex'

/**
 * Cycles the tabs of a visible inner dock. The workspace layout dispatches
 * `workspace-cycle-inner-tab`; hidden sections ignore it.
 */
export function useDockTabCycle(props: {
  api: RefObject<DockviewApi | null>
  container: RefObject<HTMLElement | null>
}): void {
  useEffect(() => {
    const onCycle = (event: Event): void => {
      const element = props.container.current
      if (!element || element.getClientRects().length === 0) return
      const group = props.api.current?.activeGroup
      if (!group || group.panels.length < 2) return
      const detail = (event as CustomEvent<{ direction?: unknown }>).detail
      const direction = detail?.direction === 'previous' ? 'previous' : 'next'
      event.preventDefault()
      const index = group.panels.findIndex((panel) => panel.id === group.activePanel?.id)
      const next = cyclePanelIndex({
        index: Math.max(0, index),
        count: group.panels.length,
        direction,
      }).index
      group.panels[next]?.api.setActive()
    }
    window.addEventListener('workspace-cycle-inner-tab', onCycle)
    return () => window.removeEventListener('workspace-cycle-inner-tab', onCycle)
  }, [props.api, props.container])
}
