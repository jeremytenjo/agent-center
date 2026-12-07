import { useEffect, useRef, useState } from 'react'
import useSWR from 'swr'

import { useProjectSetup } from '../useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../useSetupProvider/useSetupProvider'
import {
  sendSetupHandoff,
  startProjectSetupChat,
} from '../../lib/projectSetup/projectSetup'
import { useSetupDeferrals } from '../../lib/projectSetup/setupDeferrals'
import { apiGet, apiPost } from '../../utils/api'

const COMPLETION_MAX_WAIT_MS = 2 * 60_000
const COMPLETION_RETRY_MS = 5_000
const START_RETRY_MS = 5_000

/**
 * Keeps the built-in setup agent conversation available on every project page.
 * The conversation lives in the agents rail, so the shell only needs to ensure
 * it exists while setup is pending and hand it to the assistant once setup is
 * done. A missing config is written with the defaults instead of being asked
 * about. A project that is already set up gets no setup chat.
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
    void (async () => {
      let issues = setup.issues
      let configCreated = false
      if (issues.some((issue) => issue.id === 'config-missing')) {
        const written = await apiPost<{ created: boolean }>({
          path: '/api/project/config/default',
          body: {},
        }).catch(() => null)
        if (written?.created) {
          configCreated = true
          issues = issues.filter((issue) => issue.id !== 'config-missing')
          setup.refresh()
        }
      }
      const result = await startProjectSetupChat({
        issues,
        needsProvider: !provider.ready,
        configCreated,
      })
      setConversationId(result.conversationId)
    })().catch(() => {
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

  // Steps answered with "Not now" do not hold the handoff back.
  const deferred = useSetupDeferrals(conversationId)
  const setupDone =
    Boolean(conversationId) &&
    !setup.loading &&
    setup.issues.every((issue) => deferred.includes(issue.id)) &&
    provider.ready
  // The setup agent may fix the config itself, so the checks can pass mid-turn
  // (e.g. while it is still verifying). Wait for the turn to end so the
  // handoff does not interrupt the agent while it is still working.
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
  // Never let the handoff hang: if the agent stays busy (waiting on a
  // question, or a stuck turn) or the conversation cannot be read, send it
  // anyway after a bounded wait.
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
      sendSetupHandoff({ conversationId }).catch(() => {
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
