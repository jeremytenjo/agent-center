import { z } from 'zod'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { readBody, sendJson } from '../../../../server/api/http/http'
import type { Route, RouteProps } from '../../../../server/api/routeContext/routeContext'
import { isTrustedHostRequest } from '../../../handoffs/server/handoffRoutes/handoffRoutes'
import {
  claimDueScheduledRuns,
  readScheduledAgentView,
  removeScheduledAgentSchedule,
  setScheduledAgentPaused,
} from '../../core/scheduledAgentActions/scheduledAgentActions'
import { readScheduledAgentSchedule } from '../../core/scheduledAgentSchedule/scheduledAgentSchedule'
import {
  readScheduledAgentConversation,
  startScheduledRun,
} from '../startScheduledRun/startScheduledRun'

/**
 * Scheduled agent endpoints. Handlers validate, check the id names a
 * Scheduled setup conversation, call the core, and broadcast
 * `scheduled-agents-changed`. Firing schedules needs the desktop host token,
 * so an agent can't start runs in a loop.
 */

const agentPath = (suffix = '') =>
  new RegExp(`^/api/scheduled-agents/([A-Za-z0-9][A-Za-z0-9-]{0,79})${suffix}$`)

const pausedSchema = z.object({ paused: z.boolean() }).strict()

const changed = (props: RouteProps) =>
  props.broadcast({ type: 'scheduled-agents-changed', at: new Date().toISOString() })

/** The id in the path, once it is known to be a Scheduled setup conversation. */
async function agentId(props: RouteProps): Promise<string> {
  const id = props.match[1]
  await readScheduledAgentConversation({ root: props.options.root, id })
  return id
}

export const scheduledAgentRoutes: Route[] = [
  {
    method: 'POST',
    path: '/api/scheduled-agents/scheduled-runs',
    handle: async (props) => {
      if (
        !isTrustedHostRequest({
          request: props.request,
          hostToken: props.publishingHostToken,
        }).trusted
      )
        throw new AgentCenterError({
          code: ERROR_CODES.repositoryBoundary,
          message:
            'Only the Agent Center desktop host fires Scheduled agents. Use Run now to start a run.',
        })
      const root = props.options.root
      const now = new Date()
      const { runs, skipped } = await claimDueScheduledRuns({ root, now })
      const started = await Promise.all(
        runs.map((run) =>
          startScheduledRun({
            root,
            id: run.id,
            schedule: run.schedule,
            conversationRunner: props.conversationRunner,
            now,
          })
            .then(({ conversationId }) => ({ agentId: run.id, conversationId }))
            .catch((error: unknown) => ({
              agentId: run.id,
              error: error instanceof Error ? error.message : String(error),
            })),
        ),
      )
      if (runs.length || skipped > 0) changed(props)
      sendJson({ response: props.response, status: 200, body: { runs: started } })
    },
  },
  {
    method: 'GET',
    path: agentPath(),
    handle: async (props) => {
      const id = await agentId(props)
      sendJson({
        response: props.response,
        status: 200,
        body: await readScheduledAgentView({ root: props.options.root, id }),
      })
    },
  },
  {
    method: 'POST',
    path: agentPath('/paused'),
    handle: async (props) => {
      const parsed = pausedSchema.safeParse(await readBody({ request: props.request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Say whether the Scheduled agent is paused.',
        })
      const id = await agentId(props)
      await setScheduledAgentPaused({
        root: props.options.root,
        id,
        paused: parsed.data.paused,
      })
      changed(props)
      sendJson({ response: props.response, status: 200, body: parsed.data })
    },
  },
  {
    method: 'POST',
    path: agentPath('/run'),
    handle: async (props) => {
      const id = await agentId(props)
      const root = props.options.root
      const read = await readScheduledAgentSchedule({ root, id })
      if (!read.found || !('schedule' in read))
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Finish setting this agent up before running it.',
        })
      const { conversationId } = await startScheduledRun({
        root,
        id,
        schedule: read.schedule,
        conversationRunner: props.conversationRunner,
        now: new Date(),
      }).finally(() => changed(props))
      sendJson({ response: props.response, status: 201, body: { conversationId } })
    },
  },
  {
    method: 'DELETE',
    path: agentPath(),
    handle: async (props) => {
      const id = await agentId(props)
      await removeScheduledAgentSchedule({ root: props.options.root, id })
      changed(props)
      sendJson({ response: props.response, status: 200, body: {} })
    },
  },
]
