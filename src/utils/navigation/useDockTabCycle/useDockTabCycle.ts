import { useEffect, type RefObject } from 'react'
import type { DockviewApi } from 'dockview-react'

import {
  isGlobalBrowserFocused,
  previewPanel,
} from '../../../modules/browser/lib/browserNewTab/browserNewTab'
import { cyclePanelIndex } from '../cyclePanelIndex/cyclePanelIndex'

/**
 * Cycles the tabs of a visible inner dock. The workspace layout dispatches
 * `workspace-cycle-inner-tab`; hidden sections and unfocused browsers ignore it.
 */
export function useDockTabCycle(props: {
  api: RefObject<DockviewApi | null>
  container: RefObject<HTMLElement | null>
  /** When set, preview-targeted cycle events only match this dock's prefix. */
  previewPrefix?: string
  /** When true, untargeted cycle events only apply while focus is inside this dock. */
  onlyWhenFocused?: boolean
}): void {
  useEffect(() => {
    const onCycle = (event: Event): void => {
      if (event.defaultPrevented) return
      const element = props.container.current
      if (!element || element.getClientRects().length === 0) return
      const detail = (event as CustomEvent<{ direction?: unknown; previewId?: unknown }>)
        .detail
      const previewId =
        typeof detail?.previewId === 'string' && detail.previewId
          ? detail.previewId
          : undefined
      let group = props.api.current?.activeGroup
      if (previewId) {
        if (!props.previewPrefix || !previewId.startsWith(props.previewPrefix)) return
        group =
          previewPanel({
            dock: props.api.current,
            event,
            previewPrefix: props.previewPrefix,
          }).panel?.group ?? group
        event.preventDefault()
        if (!element.contains(document.activeElement))
          element.focus({ preventScroll: true })
      } else {
        const globalFocused = isGlobalBrowserFocused()
        const inGlobalBrowser = Boolean(element.closest('[data-global-browser]'))
        if (globalFocused !== inGlobalBrowser) {
          if (globalFocused || props.onlyWhenFocused) return
        }
      }
      if (!group || group.panels.length < 2) return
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
  }, [props.api, props.container, props.previewPrefix, props.onlyWhenFocused])
}
