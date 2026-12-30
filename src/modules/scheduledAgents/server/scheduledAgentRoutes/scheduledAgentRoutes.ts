import { z } from 'zod'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { readBody, sendJson } from '../../../../server/api/http/http'
import type { Route, RouteProps } from '../../../../server/api/routeContext/routeContext'
import { isTrustedHostRequest } from '../../../handoffs/server/handoffRoutes/handoffRoutes'
import { getAgentConversation } from '../../../../core/agents/agentConversations/agentConversations'
import {
  claimDueScheduledRuns,
  listScheduledAgentViews,
  readScheduledAgentView,
  setScheduledAgentPaused,
} from '../../core/scheduledAgentActions/scheduledAgentActions'
import { deleteScheduledAgent } from '../../core/deleteScheduledAgent/deleteScheduledAgent'
import { readScheduledAgentSchedule } from '../../core/scheduledAgentSchedule/scheduledAgentSchedule'
import { readScheduledAgentTask } from '../../core/scheduledAgentTask/scheduledAgentTask'
import { readScheduledAgentSetupLink } from '../../core/scheduledAgentSetupLink/scheduledAgentSetupLink'
import { SCHEDULED_AGENT_TYPE_ID } from '../../core/scheduledAgentType/scheduledAgentType'
import { startScheduledRun } from '../startScheduledRun/startScheduledRun'

/**
 * Scheduled agent endpoints, keyed by the agent's folder name. Handlers
 * validate, call the core, and broadcast `scheduled-agents-changed`. Firing
 * schedules needs the desktop host token, so an agent can't start runs in a
 * loop.
 */

const agentPath = (suffix = '') =>
  new RegExp(`^/api/scheduled-agents/([a-z0-9][a-z0-9-]{0,63})${suffix}$`)

const pausedSchema = z.object({ paused: z.boolean() }).strict()

const changed = (props: RouteProps) =>
  props.broadcast({ type: 'scheduled-agents-changed', at: new Date().toISOString() })

/** The agent in the path, once its tracked folder has a schedule.json. */
async function agentId(props: RouteProps): Promise<string> {
  const id = props.match[1]
  const read = await readScheduledAgentSchedule({ root: props.options.root, id })
  if (!read.found)
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: `There is no Scheduled agent ${id} in this project.`,
    })
  return id
}

export const scheduledAgentRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/scheduled-agents',
    handle: async (props) => {
      sendJson({
        response: props.response,
        status: 200,
        body: await listScheduledAgentViews({ root: props.options.root }),
      })
    },
  },
  {
    method: 'GET',
    path: agentPath('/task'),
    handle: async (props) => {
      const id = await agentId(props)
      sendJson({
        response: props.response,
        status: 200,
        body: await readScheduledAgentTask({ root: props.options.root, id }),
      })
    },
  },
  {
    method: 'GET',
    path: /^\/api\/scheduled-agents\/setups\/([A-Za-z0-9][A-Za-z0-9-]{0,79})$/,
    handle: async (props) => {
      const root = props.options.root
      const conversation = await getAgentConversation({ root, id: props.match[1] }).catch(
        () => null,
      )
      // Setup and run conversations both name their agent in their subject.
      const agentId =
        conversation?.typeId !== SCHEDULED_AGENT_TYPE_ID ||
        conversation.typeBuiltIn !== true
          ? null
          : (await readScheduledAgentSetupLink({ root, conversationId: conversation.id }))
              .agentId
      sendJson({ response: props.response, status: 200, body: { agentId } })
    },
  },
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
      // Waiting until the agent writes schedule.json, so no existence check.
      const id = props.match[1]
      sendJson({
        response: props.response,
        status: 200,
        body: await readScheduledAgentView({ root: props.options.root, id }),
      })
    },
  },
  {
    method: 'DELETE',
    path: agentPath(),
    handle: async (props) => {
      const id = await agentId(props)
      const result = await deleteScheduledAgent({ root: props.options.root, id }).finally(
        () => changed(props),
      )
      sendJson({ response: props.response, status: 200, body: result })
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
      if (!('schedule' in read))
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
]
