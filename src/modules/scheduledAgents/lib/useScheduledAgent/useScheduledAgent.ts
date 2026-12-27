import { useState } from 'react'
import { z } from 'zod'

import { apiPost } from '../../../../utils/api/api/api'
import { useApiResource } from '../../../../utils/api/useApiResource/useApiResource'
import {
  scheduledAgentViewSchema,
  type ScheduledAgentView,
} from '../../../../schemas/scheduledAgent.schema'

const EVENTS = { types: ['scheduled-agents-changed', 'agent-conversations-changed'] }

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * One Scheduled agent's schedule and the actions on it: pause or resume, and
 * run now. Each action refreshes the view and reports its own error.
 */
export function useScheduledAgent(props: { agentId: string }): {
  view: ScheduledAgentView | null
  error: string | null
  busy: boolean
  setPaused: (paused: boolean) => Promise<void>
  runNow: () => Promise<string | null>
} {
  const path = `/api/scheduled-agents/${props.agentId}`
  const resource = useApiResource({
    path,
    events: EVENTS,
    schema: scheduledAgentViewSchema,
  })
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const act = async <T>(run: () => Promise<T>): Promise<T | null> => {
    setBusy(true)
    setActionError(null)
    try {
      return await run()
    } catch (error) {
      setActionError(messageOf(error))
      return null
    } finally {
      setBusy(false)
      resource.refresh()
    }
  }
  return {
    view: resource.data,
    error: actionError ?? resource.error,
    busy,
    setPaused: async (paused) => {
      await act(() => apiPost({ path: `${path}/paused`, body: { paused } }))
    },
    runNow: async () =>
      (
        await act(() =>
          apiPost<{ conversationId: string }>({ path: `${path}/run`, body: {} }),
        )
      )?.conversationId ?? null,
  }
}

const setupLinkSchema = z.object({ agentId: z.string().nullable() }).strict()

/** The Scheduled agent a setup conversation made, once it has named one. */
export function useScheduledAgentSetup(props: { conversationId: string }): {
  agentId: string | null
  loaded: boolean
} {
  const resource = useApiResource({
    path: `/api/scheduled-agents/setups/${props.conversationId}`,
    events: EVENTS,
    schema: setupLinkSchema,
  })
  return { agentId: resource.data?.agentId ?? null, loaded: resource.data !== null }
}
