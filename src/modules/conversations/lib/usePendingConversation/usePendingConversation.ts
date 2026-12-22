import { useEffect } from 'react'

import { openConversation } from '../openConversation/openConversation'
import { desktopBridge } from '@agent-center/utils/host/host/host'

/**
 * Opens a conversation the desktop host started for this window, such as the
 * Database Update Agent from the database banner. A window that was still
 * loading takes it once it mounts.
 */
export function usePendingConversation(): void {
  useEffect(() => {
    const bridge = desktopBridge()
    const take = (): void => {
      void bridge
        ?.takePendingConversation?.()
        .then((conversationId) => {
          if (conversationId) openConversation({ conversationId })
        })
        .catch(() => undefined)
    }
    take()
    return bridge?.onConversationPending?.(take)
  }, [])
}
