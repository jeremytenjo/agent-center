import { useEffect } from 'react'
import { type WebsiteParams } from '../../WorkspacePage/WebsitePanel/WebsitePanel'
import { getPersistablePreviewUrl } from '../../WorkspacePage/utils/workspaceLayout'
import { previewIdFor } from '../../WorkspacePage/workspaceDockContext'
import { desktopBridge } from '../../../utils/host/host/host'
import {
  eventPreviewId,
  isGlobalBrowserFocused,
  isGlobalPreviewId,
  newTabGroup,
} from '../../../modules/browser/lib/browserNewTab/browserNewTab'
import {
  GLOBAL_LAYOUT_STORAGE_KEY,
  GLOBAL_PREVIEW_PREFIX,
  GLOBAL_WORKSPACE_ID,
  addBrowserTab,
  applyExternalBrowserLayout,
  closeActiveBrowserTab,
  reopenClosedBrowserTab,
  saveBrowserLayout,
  type BrowserDockRefs,
} from '../globalBrowserDock/globalBrowserDock'

function targetsGlobalBrowser(props: { previewId?: string; embedded: boolean }): boolean {
  if (props.previewId) return isGlobalPreviewId(props.previewId)
  return !props.embedded
}

/** Tabs the desktop host opens, closes or reopens for the global browser. */
export function useBrowserBridgeEvents(props: {
  refs: BrowserDockRefs
  embedded: boolean
}) {
  const { refs, embedded } = props
  useEffect(() => {
    const bridge = desktopBridge()
    const unsubscribePopup = bridge?.onPreviewPopupTab?.((request) => {
      if (!request.openerId.startsWith(GLOBAL_PREVIEW_PREFIX)) return
      const opener = refs.dock.current?.getPanel(
        request.openerId.slice(GLOBAL_PREVIEW_PREFIX.length),
      )
      let title = 'New tab'
      try {
        title = new URL(request.url).hostname || title
      } catch {
        /* Keep the default title. */
      }
      addBrowserTab({
        refs,
        id: request.panelId,
        url: request.url,
        title,
        groupId: opener?.api.group.id,
        inactive: request.background === true,
      })
    })
    const unsubscribeAgentTab = embedded
      ? undefined
      : bridge?.onPreviewAgentTab?.((request) => {
          let title = 'Agent tab'
          try {
            title = new URL(request.url).hostname || title
          } catch {
            /* Keep the default title. */
          }
          addBrowserTab({
            refs,
            id: request.panelId,
            url: request.url,
            title,
          })
        })
    const unsubscribeClosed = bridge?.onPreviewClosed?.((request) => {
      if (!request.id.startsWith(GLOBAL_PREVIEW_PREFIX)) return
      const panel = refs.dock.current?.getPanel(
        request.id.slice(GLOBAL_PREVIEW_PREFIX.length),
      )
      if (!panel || panel.view.contentComponent !== 'website') return
      panel.api.close()
      saveBrowserLayout({ refs })
    })
    const unsubscribeNewTab = bridge?.onPreviewNewTabRequest?.((request) => {
      if (!targetsGlobalBrowser({ previewId: request?.id, embedded })) return
      addBrowserTab({
        refs,
        ...newTabGroup({
          dock: refs.dock.current,
          event: new CustomEvent('', { detail: { previewId: request?.id } }),
          previewPrefix: GLOBAL_PREVIEW_PREFIX,
        }),
      })
    })
    const unsubscribeCloseTab = bridge?.onPreviewCloseTabRequest?.((request) => {
      if (!targetsGlobalBrowser({ previewId: request?.id, embedded })) return
      closeActiveBrowserTab({
        refs,
        event: new CustomEvent('', { detail: { previewId: request?.id } }),
      })
    })
    const unsubscribeReopenTab = bridge?.onPreviewReopenTab?.((request) => {
      if (!targetsGlobalBrowser({ previewId: request?.id, embedded })) return
      reopenClosedBrowserTab({ refs })
    })
    const unsubscribeCycleTab = bridge?.onPreviewCycleSectionTab?.(
      (direction, request) => {
        if (!targetsGlobalBrowser({ previewId: request?.id, embedded })) return
        window.dispatchEvent(
          new CustomEvent('workspace-cycle-inner-tab', {
            detail: { direction, previewId: request?.id },
            cancelable: true,
          }),
        )
      },
    )
    const unsubscribeCloseActive = bridge?.onCloseActiveTab?.(() => {
      if (embedded && !isGlobalBrowserFocused()) return
      closeActiveBrowserTab({ refs })
    })
    const unsubscribeFocusTab = bridge?.onPreviewFocusTab?.((request) => {
      if (!request.tabId.startsWith(GLOBAL_PREVIEW_PREFIX)) return
      const panel = refs.dock.current?.getPanel(
        request.tabId.slice(GLOBAL_PREVIEW_PREFIX.length),
      )
      panel?.api.setActive()
      window.dispatchEvent(new Event('workspace-preview-update'))
    })
    return () => {
      unsubscribePopup?.()
      unsubscribeAgentTab?.()
      unsubscribeClosed?.()
      unsubscribeNewTab?.()
      unsubscribeCloseTab?.()
      unsubscribeReopenTab?.()
      unsubscribeCycleTab?.()
      unsubscribeCloseActive?.()
      unsubscribeFocusTab?.()
    }
  }, [embedded])
}

/** Follows layout changes from other windows and URL changes inside tabs. */
export function useBrowserLayoutSync(props: { refs: BrowserDockRefs }) {
  const { refs } = props
  useEffect(() => {
    const unsubscribeDesktop = desktopBridge()?.onLayoutChanged?.((event) => {
      if (event.scope !== 'workspace' || event.workspaceId !== GLOBAL_WORKSPACE_ID) return
      applyExternalBrowserLayout({ refs, value: event.layout })
    })
    const onStorage = (event: StorageEvent): void => {
      if (event.key !== GLOBAL_LAYOUT_STORAGE_KEY || !event.newValue) return
      try {
        applyExternalBrowserLayout({ refs, value: JSON.parse(event.newValue) })
      } catch {
        /* Ignore invalid local data. */
      }
    }
    window.addEventListener('storage', onStorage)
    return () => {
      unsubscribeDesktop?.()
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  useEffect(() => {
    return desktopBridge()?.onPreviewState((state) => {
      if (!state.id.startsWith(GLOBAL_PREVIEW_PREFIX)) return
      const panel = refs.dock.current?.getPanel(
        state.id.slice(GLOBAL_PREVIEW_PREFIX.length),
      )
      if (!panel || panel.view.contentComponent !== 'website') return
      const params = (panel.params ?? {}) as WebsiteParams
      const { url } = getPersistablePreviewUrl({
        url: state.url,
        loading: state.loading,
        project: false,
      })
      if (!url || url === params.url) return
      panel.api.updateParameters({ ...params, url })
      saveBrowserLayout({ refs })
    })
  }, [])
}

/** Window events and shortcuts for tabs, both standalone and when focused in the sidebar. */
export function useBrowserWindowEvents(props: {
  refs: BrowserDockRefs
  embedded: boolean
}) {
  const { refs, embedded } = props
  useEffect(() => {
    const refreshActiveTab = (): void => {
      const panel = refs.dock.current?.activePanel
      if (!panel) return
      window.dispatchEvent(
        new CustomEvent('workspace-refresh-preview', {
          detail: previewIdFor({ workspaceId: GLOBAL_WORKSPACE_ID, panelId: panel.id }),
        }),
      )
    }
    const addWebsite = (event: Event): void => {
      if (!targetsGlobalBrowser({ previewId: eventPreviewId(event), embedded })) return
      addBrowserTab({
        refs,
        ...newTabGroup({
          dock: refs.dock.current,
          event,
          previewPrefix: GLOBAL_PREVIEW_PREFIX,
        }),
      })
    }
    const closeActiveTab = (event: Event): void => {
      if (!targetsGlobalBrowser({ previewId: eventPreviewId(event), embedded })) return
      closeActiveBrowserTab({ refs, event })
    }
    const openBrowserUrl = (event: Event): void => {
      if (embedded || !refs.dock.current || !refs.layoutReady.current) return
      const detail = (event as CustomEvent<{ url?: unknown }>).detail
      if (!detail || typeof detail.url !== 'string') return
      let url: URL
      try {
        url = new URL(detail.url)
      } catch {
        return
      }
      if (url.protocol !== 'https:' && url.protocol !== 'http:') return
      event.preventDefault()
      addBrowserTab({
        refs,
        url: url.href,
        title: url.hostname,
      })
    }
    const reopenClosedTab = (): void => {
      if (embedded) return
      reopenClosedBrowserTab({ refs })
    }
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (embedded && !isGlobalBrowserFocused()) return
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      if (event.defaultPrevented || event.isComposing || event.repeat) return
      const key = event.key.toLowerCase()
      if (event.shiftKey && key === 't') {
        event.preventDefault()
        event.stopPropagation()
        reopenClosedBrowserTab({ refs })
        return
      }
      if (!event.shiftKey && key === 't') {
        event.preventDefault()
        event.stopPropagation()
        addBrowserTab({
          refs,
          ...newTabGroup({
            dock: refs.dock.current,
            previewPrefix: GLOBAL_PREVIEW_PREFIX,
          }),
        })
        return
      }
      if (!event.shiftKey && key === 'r') {
        event.preventDefault()
        event.stopPropagation()
        refreshActiveTab()
        return
      }
      if (!event.shiftKey && key === 'w') {
        event.preventDefault()
        event.stopPropagation()
        closeActiveBrowserTab({ refs })
      }
    }
    if (!embedded) {
      window.addEventListener('workspace-refresh-focused-preview', refreshActiveTab)
      window.addEventListener('workspace-open-browser-url', openBrowserUrl)
      window.addEventListener('workspace-reopen-closed-tab', reopenClosedTab)
    }
    window.addEventListener('workspace-add-website', addWebsite)
    window.addEventListener('workspace-close-active-website-tab', closeActiveTab)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      if (!embedded) {
        window.removeEventListener('workspace-refresh-focused-preview', refreshActiveTab)
        window.removeEventListener('workspace-open-browser-url', openBrowserUrl)
        window.removeEventListener('workspace-reopen-closed-tab', reopenClosedTab)
      }
      window.removeEventListener('workspace-add-website', addWebsite)
      window.removeEventListener('workspace-close-active-website-tab', closeActiveTab)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [embedded])
}
