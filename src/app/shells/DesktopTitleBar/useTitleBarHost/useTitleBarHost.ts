import { useEffect, useState, type MutableRefObject } from 'react'
import { withAgentCenterParams } from '../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { requestOpenNotification } from '../../../../utils/navigation/openNotificationEvent/openNotificationEvent'
import { openPhoneAppOnMac } from '../../../../modules/phoneAccess/ui/openPhoneAppOnMac/openPhoneAppOnMac'
import type { TitleBarMenuState } from '../../../../utils/host/titleBarMenuActions/titleBarMenuActions'
import {
  setTitleBarMenuState,
  subscribeTitleBarMenuAction,
} from '../../../../utils/host/titleBarMenuBridge/titleBarMenuBridge'
import { desktopBridge } from '../../../../utils/host/host/host'

/** Notifications the host hands over, and the title bar menu actions from the host or the web menu. */
export function useTitleBarHostEvents(props: {
  togglePinRef: MutableRefObject<() => Promise<void>>
  toggleAgentsRef: MutableRefObject<() => void>
  toggleComposerView: () => void
  setPanelTabsOpen: (open: boolean) => void
  setPhoneQrOpen: (open: boolean) => void
}) {
  const { togglePinRef, toggleAgentsRef, setPanelTabsOpen, setPhoneQrOpen } = props
  useEffect(() => {
    // The host hands over notifications opened from the bell or from macOS,
    // including one whose project was still loading.
    const bridge = desktopBridge()
    void bridge
      ?.takePendingNotification?.()
      .then((notification) => {
        if (notification) requestOpenNotification(notification)
      })
      .catch(() => undefined)
    return bridge?.onNotificationOpen?.(requestOpenNotification)
  }, [])
  useEffect(() => {
    const handleAction = (action: string): void => {
      if (action === 'toggle-pin') void togglePinRef.current()
      if (action === 'toggle-agents') toggleAgentsRef.current()
      if (action === 'toggle-composer-view') props.toggleComposerView()
      if (action === 'open-panel-tabs')
        window.requestAnimationFrame(() => setPanelTabsOpen(true))
      if (action === 'open-phone-qr') setPhoneQrOpen(true)
      if (action === 'open-phone-app-on-mac')
        // Phone access is off or Tailscale is down: the settings card says why.
        void openPhoneAppOnMac().catch(() => {
          window.location.hash = withAgentCenterParams('#/settings/phone-access')
        })
      if (action === 'open-app-settings')
        window.location.hash = withAgentCenterParams('#/settings/ai-providers')
      if (action === 'reload') desktopBridge()?.reloadHost?.()
    }
    const offDesktop = desktopBridge()?.onTitleBarMenuAction?.(handleAction)
    const { unsubscribe: offBridge } = subscribeTitleBarMenuAction({
      onAction: handleAction,
    })
    return () => {
      offDesktop?.()
      offBridge()
    }
  }, [])
}

/** Whether the window stays on top, and the toggle that changes it. */
export function usePinnedWindow() {
  const [pinned, setPinned] = useState(false)
  const [pending, setPending] = useState(false)
  useEffect(() => {
    void desktopBridge()
      ?.isAlwaysOnTop()
      .then(setPinned)
      .catch(() => undefined)
  }, [])

  const toggle = async (): Promise<void> => {
    const bridge = desktopBridge()
    if (!bridge || pending) return
    setPending(true)
    try {
      setPinned(await bridge.toggleAlwaysOnTop())
    } finally {
      setPending(false)
    }
  }
  return { pinned, pending, toggle }
}

/** Keeps the host's title bar menu in step with the state it shows. */
export function useTitleBarMenuSync(props: { state: TitleBarMenuState }) {
  const { state } = props
  useEffect(() => {
    setTitleBarMenuState({ state })
  }, [
    state.pinned,
    state.composerView,
    state.panelTabs,
    state.agentsOpen,
    state.phoneQr,
    state.phoneApp,
  ])

  useEffect(() => () => setTitleBarMenuState({ state: null }), [])
}
