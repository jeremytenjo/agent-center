import { useCallback, useEffect, useRef, type RefObject } from 'react'
import type { DockviewApi } from 'dockview-react'
import { desktopBridge } from '../../../../../utils/host/host/host'
import {
  isGlobalBrowserFocused,
  isGlobalPreviewId,
  requestCloseTab,
  requestNewTab,
} from '../../../../browser/lib/browserNewTab/browserNewTab'

/** Tab shortcuts (cycle, new, close, refresh, reopen) from the keyboard and the desktop host. */
export function useDockShortcuts(props: { apiRef: RefObject<DockviewApi | null> }) {
  const { apiRef } = props
  const closeRequestAt = useRef(0)
  const closeActiveTab = useCallback((request?: { previewId?: string }) => {
    if (isGlobalPreviewId(request?.previewId)) return
    const now = Date.now()
    if (now - closeRequestAt.current < 80) return
    closeRequestAt.current = now
    if (request?.previewId) {
      if (apiRef.current?.activePanel?.id === 'main')
        requestCloseTab({ previewId: request.previewId })
      return
    }
    if (isGlobalBrowserFocused()) return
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
    if (active === 'main') requestCloseTab({})
    else if (active === 'terminal')
      window.dispatchEvent(new Event('workspace-close-active-terminal-tab'))
  }, [])
  const cycleFocusedTabs = useCallback(
    (cycle: { direction: 'next' | 'previous'; previewId?: string }) => {
      window.dispatchEvent(
        new CustomEvent('workspace-cycle-inner-tab', {
          detail: { direction: cycle.direction, previewId: cycle.previewId },
          cancelable: true,
        }),
      )
    },
    [],
  )
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key !== 'Tab' || event.defaultPrevented || event.isComposing) return
      if (isGlobalBrowserFocused()) return
      event.preventDefault()
      event.stopPropagation()
      cycleFocusedTabs({
        direction: event.shiftKey ? 'previous' : 'next',
      })
    }
    const unsubscribe = desktopBridge()?.onPreviewCycleSectionTab?.(
      (direction, request) => {
        if (isGlobalPreviewId(request?.id)) return
        cycleFocusedTabs({ direction, previewId: request?.id })
      },
    )
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      unsubscribe?.()
    }
  }, [cycleFocusedTabs])
  useEffect(() => {
    const bridge = desktopBridge()
    if (!bridge) return
    const unsubscribeNewTab = bridge.onPreviewNewTabRequest?.((request) => {
      if (isGlobalPreviewId(request?.id)) return
      if (apiRef.current?.activePanel?.id !== 'main') return
      // The preview id says which split the shortcut came from.
      requestNewTab({ previewId: request?.id })
    })
    const unsubscribeCloseTab = bridge.onPreviewCloseTabRequest?.((request) => {
      if (isGlobalPreviewId(request?.id)) return
      if (apiRef.current?.activePanel?.id !== 'main') return
      closeActiveTab({ previewId: request?.id })
    })
    const unsubscribeReopenTab = bridge.onPreviewReopenTab?.((request) => {
      if (isGlobalPreviewId(request?.id)) return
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
    const refresh = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== 'r' ||
        !(event.metaKey || event.ctrlKey) ||
        event.altKey ||
        event.shiftKey
      )
        return
      if (isGlobalBrowserFocused()) return
      event.preventDefault()
      event.stopPropagation()
      if (apiRef.current?.activePanel?.id === 'main')
        window.dispatchEvent(new Event('workspace-refresh-focused-preview'))
    }
    const newTab = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      if (event.key.toLowerCase() !== 't') return
      if (isGlobalBrowserFocused()) return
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
      if (isGlobalBrowserFocused()) return
      event.preventDefault()
      event.stopPropagation()
      closeActiveTab()
    }
    window.addEventListener('keydown', refresh, true)
    window.addEventListener('keydown', newTab, true)
    window.addEventListener('keydown', closeTab, true)
    return () => {
      window.removeEventListener('keydown', refresh, true)
      window.removeEventListener('keydown', newTab, true)
      window.removeEventListener('keydown', closeTab, true)
    }
  }, [closeActiveTab])
}
