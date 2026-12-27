import { useState } from 'react'
import { z } from 'zod'

import { apiDelete, apiPost } from '../../../../utils/api/api/api'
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

/**
 * The Scheduled agent a conversation belongs to: the one a setup conversation
 * named, or the one a run ran. `null` skips the request.
 */
export function useScheduledAgentSetup(props: { conversationId: string | null }): {
  agentId: string | null
  loaded: boolean
} {
  const resource = useApiResource({
    path:
      props.conversationId === null
        ? null
        : `/api/scheduled-agents/setups/${props.conversationId}`,
    events: EVENTS,
    schema: setupLinkSchema,
  })
  return { agentId: resource.data?.agentId ?? null, loaded: resource.data !== null }
}

const deletedSchema = z.object({ committed: z.boolean() }).strict()

/**
 * The Scheduled job a conversation belongs to, while its schedule exists, and
 * the action that deletes it. Only Scheduled conversations ask the server.
 */
export function useScheduledJob(props: {
  conversationId: string | null
  scheduled: boolean
}): { agentId: string | null; deleteJob: (agentId: string) => Promise<void> } {
  const { agentId } = useScheduledAgentSetup({
    conversationId: props.scheduled ? props.conversationId : null,
  })
  const view = useApiResource({
    path: agentId ? `/api/scheduled-agents/${agentId}` : null,
    events: EVENTS,
    schema: scheduledAgentViewSchema,
  })
  const exists = Boolean(view.data && view.data.state !== 'waiting')
  return {
    agentId: exists ? agentId : null,
    deleteJob: async (id) => {
      try {
        await apiDelete({
          path: `/api/scheduled-agents/${id}`,
          body: {},
          schema: deletedSchema,
        })
      } finally {
        view.refresh()
      }
    },
  }
}
