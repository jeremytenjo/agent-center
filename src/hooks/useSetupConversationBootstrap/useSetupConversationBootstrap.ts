import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'

import { useProjectSetup } from '../useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../useSetupProvider/useSetupProvider'
import {
  recordSetupCompletion,
  startProjectSetupChat,
} from '../../lib/projectSetup/projectSetup'
import { apiGet } from '../../utils/api'

const COMPLETION_MAX_WAIT_MS = 2 * 60_000
const COMPLETION_RETRY_MS = 5_000
const START_RETRY_MS = 5_000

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
  // Bumped after a failed start so the effect below tries again.
  const [startAttempt, setStartAttempt] = useState(0)
  const [completionRecorded, setCompletionRecorded] = useState(false)

  useEffect(() => {
    if (setup.loading || provider.loading || started.current) return
    // A project that is already set up does not get a setup conversation; the
    // assistant stays available through New conversation.
    if (!setup.needsSetup && provider.ready) return
    started.current = true
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    void startProjectSetupChat({
      issues: setup.issues,
      needsProvider: !provider.ready,
    })
      .then((result) => setConversationId(result.conversationId))
      .catch(() => {
        // Clearing the flag alone never re-runs the effect; schedule a retry.
        started.current = false
        retryTimer = setTimeout(
          () => setStartAttempt((attempt) => attempt + 1),
          START_RETRY_MS,
        )
      })
    return () => clearTimeout(retryTimer)
  }, [
    provider.loading,
    provider.ready,
    setup.issues,
    setup.loading,
    setup.needsSetup,
    startAttempt,
  ])

  const setupDone =
    Boolean(conversationId) && !setup.loading && !setup.needsSetup && provider.ready
  // The setup agent usually fixes the config itself, so the checks can pass
  // mid-turn (e.g. while it is still verifying). Wait for the turn to end so
  // the completion message does not appear while the agent is still working.
  // Same key as AgentConversationPane, so SWR shares the request.
  const inspection = useSWR<{ busy: boolean; conversation: { workingSince?: string } }>(
    setupDone && conversationId && !completionRecorded
      ? `/api/agent-conversations/${encodeURIComponent(conversationId)}`
      : null,
    (path: string) => apiGet({ path }),
    { refreshInterval: 1500, shouldRetryOnError: false },
  )
  const agentIdle = Boolean(
    inspection.data &&
    !inspection.data.busy &&
    !inspection.data.conversation.workingSince,
  )
  // Never let the completion message hang: if the agent stays busy (waiting
  // on a question, or a stuck turn) or the conversation cannot be read, post
  // it anyway after a bounded wait.
  const [waitExpired, setWaitExpired] = useState(false)
  useEffect(() => {
    if (!setupDone || completionRecorded) return
    const timer = setTimeout(() => setWaitExpired(true), COMPLETION_MAX_WAIT_MS)
    return () => clearTimeout(timer)
  }, [completionRecorded, setupDone])
  const readyToRecord = agentIdle || Boolean(inspection.error) || waitExpired

  // A failed post retries after a delay instead of looping immediately.
  const [retryAt, setRetryAt] = useState(0)
  useEffect(() => {
    if (!conversationId || !setupDone || !readyToRecord || completionRecorded) return
    const delay = Math.max(0, retryAt - Date.now())
    const timer = setTimeout(() => {
      setCompletionRecorded(true)
      recordSetupCompletion({ conversationId }).catch(() => {
        setRetryAt(Date.now() + COMPLETION_RETRY_MS)
        setCompletionRecorded(false)
      })
    }, delay)
    return () => clearTimeout(timer)
  }, [completionRecorded, conversationId, readyToRecord, retryAt, setupDone])

  return {
    conversationId,
    needsSetup: setup.needsSetup,
    needsProvider: !provider.loading && !provider.ready,
  }
}
