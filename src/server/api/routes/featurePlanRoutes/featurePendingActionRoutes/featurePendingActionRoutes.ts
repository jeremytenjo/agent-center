import type { Route } from '../../../routeContext/routeContext'
import { readBody, sendJson } from '../../../http/http'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import {
  loadPendingActions,
  resolvePendingAction,
} from '../../../../../core/approvals/pendingActions/resolvePendingAction'
import { pendingActionBodySchema } from '../../../../../schemas/pendingAction.schema'

/** What the agent is told after the person answers a pending item from its chat. */
const agentMessage = (props: { summary: string; choice: string }): string =>
  props.choice === 'delegate'
    ? `${props.summary} Decide it yourself now with --agent-approved, explain your choice in one line, and continue.`
    : `${props.summary} Continue with the work.`

export const featurePendingActionRoutes: Route[] = [
  {
    method: 'GET',
    path: /^\/api\/features\/([a-z0-9-]+)\/pending-actions$/,
    handle: async ({ response, options, match }) => {
      const { actions } = await loadPendingActions({
        root: options.root,
        featureId: match[1],
      })
      sendJson({ response, status: 200, body: { featureId: match[1], actions } })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/features\/([a-z0-9-]+)\/pending-actions\/([A-Za-z0-9:-]+)$/,
    handle: async ({ request, response, options, runner, match }) => {
      const parsed = pendingActionBodySchema.safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Answering requires confirmHuman: true, a choice and your name.',
        })
      const featureId = match[1]
      const actionId = decodeURIComponent(match[2])
      const { summary } = await resolvePendingAction({
        root: options.root,
        featureId,
        actionId,
        choice: parsed.data.choice,
        by: parsed.data.by,
      })
      // Wake the agent so the answer unblocks it; a busy agent sees it next turn.
      const agentNotified = parsed.data.agentId
        ? await runner
            .sendFeature({
              featureId,
              agentId: parsed.data.agentId,
              message: agentMessage({ summary, choice: parsed.data.choice }),
            })
            .then(() => true)
            .catch(() => false)
        : false
      sendJson({
        response,
        status: 200,
        body: { featureId, actionId, choice: parsed.data.choice, summary, agentNotified },
      })
    },
  },
]
