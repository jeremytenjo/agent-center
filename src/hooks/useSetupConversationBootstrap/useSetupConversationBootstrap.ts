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
 * rail, so the shell only needs to ensure it exists and record completion.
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
    started.current = true
    void startProjectSetupChat({
      issues: setup.issues,
      needsProvider: !provider.ready,
    })
      .then((result) => setConversationId(result.conversationId))
      .catch(() => {
        started.current = false
      })
  }, [provider.loading, provider.ready, setup.issues, setup.loading])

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
