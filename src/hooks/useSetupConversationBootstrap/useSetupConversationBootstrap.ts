import { useEffect, useRef, useState } from 'react'

import { useProjectSetup } from '../useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../useSetupProvider/useSetupProvider'
import {
  recordSetupCompletion,
  startProjectSetupChat,
} from '../../lib/projectSetup/projectSetup'

/**
 * Keeps the built-in setup agent conversation available on every project page.
 * The old setup sidebar owned this; now the conversation lives in the agents
 * rail, so the shell only needs to ensure it exists while setup is pending and
 * record completion. A project that is already set up gets no setup chat.
 */
export function useSetupConversationBootstrap(): {
  conversationId: string | null
  needsSetup: boolean
  needsProvider: boolean
} {
  const setup = useProjectSetup()
  const provider = useSetupProvider()
  const [conversationId, setConversationId] = useState<string | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (setup.loading || provider.loading || started.current) return
    // A project that is already set up does not get a setup conversation; the
    // assistant stays available through New conversation.
    if (!setup.needsSetup && provider.ready) return
    started.current = true
    void startProjectSetupChat({
      issues: setup.issues,
      needsProvider: !provider.ready,
    })
      .then((result) => setConversationId(result.conversationId))
      .catch(() => {
        started.current = false
      })
  }, [provider.loading, provider.ready, setup.issues, setup.loading, setup.needsSetup])

  useEffect(() => {
    if (!conversationId || setup.loading || setup.needsSetup || !provider.ready) return
    void recordSetupCompletion({ conversationId })
  }, [conversationId, provider.ready, setup.loading, setup.needsSetup])

  return {
    conversationId,
    needsSetup: setup.needsSetup,
    needsProvider: !provider.loading && !provider.ready,
  }
}
