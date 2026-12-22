import { useEffect } from 'react'

import { withAgentCenterParams } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { desktopBridge } from '@agent-center/utils/host/host/host'

/**
 * In the Projects window, opens the Personal Assistant conversation that a
 * project's HQ started ("Ask Personal Assistant", "Ask about this"). A window
 * still loading when it started takes it once it asks.
 */
export function usePendingPersonalAssistant(): void {
  useEffect(() => {
    const bridge = desktopBridge()
    const take = (): void => {
      void bridge
        ?.takePendingPersonalAssistant?.()
        .then((conversationId) => {
          if (!conversationId) return
          window.location.hash = withAgentCenterParams(
            `#/personal-assistant?conversation=${encodeURIComponent(conversationId)}`,
          )
        })
        .catch(() => undefined)
    }
    take()
    return bridge?.onPersonalAssistantPending?.(take)
  }, [])
}
