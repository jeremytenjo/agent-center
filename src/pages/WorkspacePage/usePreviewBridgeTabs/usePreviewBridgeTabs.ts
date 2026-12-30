import type { Ref, AddWebsiteTab } from '../utils/workspaceDockTypes/workspaceDockTypes'
import type { DockviewApi } from 'dockview-react'
import { useEffect } from 'react'
import { desktopBridge } from '../../../utils/host/host/host'
import type { WebsiteParams } from '../WebsitePanel/WebsitePanel'
import { getPersistablePreviewUrl } from '../utils/workspaceLayout'

/** Opens popup and agent tabs the desktop host reports, and follows their navigation and closing. */
export function usePreviewBridgeTabs(props: {
  workspaceId?: string
  dock: Ref<DockviewApi | null>
  active: Ref<boolean>
  addWebsiteTab: AddWebsiteTab
  save: () => void
}) {
  const { dock, active, addWebsiteTab, save } = props
  // OAuth popups open as tabs next to the page that opened them, and close
  // with their page, like VS Code's integrated browser.
  useEffect(() => {
    const bridge = desktopBridge()
    const prefix = `workspace-${props.workspaceId ?? 'main'}-`
    const unsubscribePopup = bridge?.onPreviewPopupTab?.((request) => {
      if (!request.openerId.startsWith(prefix)) return
      const opener = dock.current?.getPanel(request.openerId.slice(prefix.length))
      let title = 'New tab'
      try {
        title = new URL(request.url).hostname || title
      } catch {
        /* Keep the default title. */
      }
      addWebsiteTab({
        id: request.panelId,
        url: request.url,
        title,
        groupId: opener?.api.group.id,
        inactive: request.background === true,
      })
    })
    // An agent's own tab opens in the workspace the user is looking at, so
    // they can watch it work; main adopts the view it already loaded.
    const unsubscribeAgentTab = bridge?.onPreviewAgentTab?.((request) => {
      if (!active.current) return
      let title = 'Agent tab'
      try {
        title = new URL(request.url).hostname || title
      } catch {
        /* Keep the default title. */
      }
      addWebsiteTab({ id: request.panelId, url: request.url, title })
    })
    const unsubscribeClosed = bridge?.onPreviewClosed?.((request) => {
      if (!request.id.startsWith(prefix)) return
      const panel = dock.current?.getPanel(request.id.slice(prefix.length))
      if (!panel || panel.view.contentComponent !== 'website') return
      panel.api.close()
      save()
    })
    const unsubscribeFocusTab = bridge?.onPreviewFocusTab?.((request) => {
      if (!request.tabId.startsWith(prefix)) return
      const panel = dock.current?.getPanel(request.tabId.slice(prefix.length))
      panel?.api.setActive()
      window.dispatchEvent(new Event('workspace-preview-update'))
    })
    return () => {
      unsubscribePopup?.()
      unsubscribeAgentTab?.()
      unsubscribeClosed?.()
      unsubscribeFocusTab?.()
    }
  }, [])

  useEffect(() => {
    return desktopBridge()?.onPreviewState((state) => {
      const prefix = `workspace-${props.workspaceId ?? 'main'}-`
      if (!state.id.startsWith(prefix)) return
      const panel = dock.current?.getPanel(state.id.slice(prefix.length))
      if (!panel || panel.view.contentComponent !== 'website') return
      const params = (panel.params ?? {}) as WebsiteParams
      const { url } = getPersistablePreviewUrl({
        url: state.url,
        loading: state.loading,
        project: params.project === true,
      })
      if (!url || url === params.url) return
      panel.api.updateParameters({ ...params, url })
      save()
    })
  }, [])
}
