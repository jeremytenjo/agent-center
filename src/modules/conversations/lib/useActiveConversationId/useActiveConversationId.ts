import { useEffect, useState } from 'react'

import { readAgentConversationParam } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'

/** The conversation open in the agents rail (`#/?conversation=<id>`), following navigation. */
export function useActiveConversationId(): { conversationId: string | null } {
  const [conversationId, setConversationId] = useState(() => readAgentConversationParam())
  useEffect(() => {
    const sync = (): void => setConversationId(readAgentConversationParam())
    window.addEventListener('hashchange', sync)
    window.addEventListener('popstate', sync)
    return () => {
      window.removeEventListener('hashchange', sync)
      window.removeEventListener('popstate', sync)
    }
  }, [])
  return { conversationId }
}
