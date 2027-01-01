import { z } from 'zod'
import { announceMessageQueueChange } from '../../../../messageQueueRoutes/messageQueueRoutes'

import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../../../core/errors/AgentCenterError'
import { listFeatureAgents } from '../../../../../../../core/agents/featureAgents/featureAgents'
import { resolveAgentModelConfig } from '../../../../../../../core/agents/agentModelSettings/agentModelSettings'
import { setFeatureAgentEffort } from '../../../../../../../core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import {
  markFeatureAgentRead,
  markFeatureAgentUnread,
  setFeatureAgentPinned,
  setFeatureAgentArchived,
} from '../../../../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { pendingAttachmentSchema } from '../../../../../../agents/attachments/attachments'
import { readBody } from '../../../../../http/http'
import {
  invalidOnFailure,
  parseOrInvalid,
} from '../../../../../invalidArguments/invalidArguments'
import type { RouteProps } from '../../../../../routeContext/routeContext'

type ActionProps = {
  route: RouteProps
  featureId: string
  agentId: string
}

const ENABLED_MODEL = 'Choose an enabled model from Agent Center settings.'

/** Sets an agent's effort level after checking that its model supports it. */
export async function setChatAgentEffort(
  props: ActionProps & { modelId: string | undefined },
): Promise<unknown> {
  const { route, featureId, agentId } = props
  const root = route.options.root
  const { effort } = parseOrInvalid({
    schema: z.object({ effort: z.string().trim().min(1).max(40) }).strict(),
    body: await readBody({ request: route.request }),
    message: 'Choose an effort level for this model.',
  })
  const model = await resolveAgentModelConfig({ root, id: props.modelId })
  const efforts = model.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  if (!efforts.includes(effort))
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `${model.label} supports ${efforts.join(', ')} effort.`,
    })
  return invalidOnFailure('Could not change the effort level.', () =>
    setFeatureAgentEffort({ root, featureId, agentId, effort }),
  )
}

/** Reads, pins or archives an agent in the inbox and returns the feature's agents. */
export async function updateChatAgentInbox(props: ActionProps): Promise<unknown> {
  const { route, featureId, agentId } = props
  const root = route.options.root
  const { action } = parseOrInvalid({
    schema: z
      .object({
        action: z.enum(['read', 'unread', 'pin', 'unpin', 'archive', 'unarchive']),
      })
      .strict(),
    body: await readBody({ request: route.request }),
    message: 'Provide a valid inbox action.',
  })
  return invalidOnFailure('Could not update the agent inbox.', async () => {
    if (action === 'read') await markFeatureAgentRead({ root, featureId, agentId })
    else if (action === 'unread')
      await markFeatureAgentUnread({ root, featureId, agentId })
    else if (action === 'pin' || action === 'unpin')
      await setFeatureAgentPinned({ root, featureId, agentId, pinned: action === 'pin' })
    else
      await setFeatureAgentArchived({
        root,
        featureId,
        agentId,
        archived: action === 'archive',
      })
    return listFeatureAgents({ root, featureId })
  })
}

/** Moves an agent to another enabled model. */
export async function setChatAgentModel(props: ActionProps): Promise<unknown> {
  const { route, featureId, agentId } = props
  const { model: modelId } = parseOrInvalid({
    schema: z.object({ model: z.string().min(1).max(80) }).strict(),
    body: await readBody({ request: route.request }),
    message: ENABLED_MODEL,
  })
  const model = await resolveAgentModelConfig({
    root: route.options.root,
    id: modelId,
  }).catch(() => undefined)
  if (!model || model.id !== modelId)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: ENABLED_MODEL,
    })
  return invalidOnFailure('Could not change the model.', () =>
    route.runner.setModel({ featureId, agentId, modelId: model.id }),
  )
}

/** Sends a person's message, with attachments and an optional model, to the agent. */
export async function sendChatAgentMessage(props: ActionProps): Promise<unknown> {
  const { route, featureId, agentId } = props
  const parsed = z
    .object({
      message: z.string().trim().max(12000),
      attachments: z.array(pendingAttachmentSchema).optional(),
      model: z.string().min(1).max(80).optional(),
      /** Queue the message behind waiting ones, or while the agent is busy, instead of refusing it. */
      queueIfBusy: z.boolean().optional(),
    })
    .strict()
    .safeParse(
      await readBody({ request: route.request, maxBytes: Number.POSITIVE_INFINITY }),
    )
  if (!parsed.success || (!parsed.data.message && !parsed.data.attachments?.length))
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Provide a message or attachments within the size limit.',
    })
  const model = parsed.data.model
    ? await resolveAgentModelConfig({
        root: route.options.root,
        id: parsed.data.model,
      }).catch(() => undefined)
    : undefined
  if (parsed.data.model && (!model || model.id !== parsed.data.model))
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: ENABLED_MODEL,
    })
  const turn = {
    featureId,
    agentId,
    message: parsed.data.message,
    attachments: parsed.data.attachments,
    model: model?.id,
  }
  if (!parsed.data.queueIfBusy) return route.runner.sendFeature(turn)
  const result = await route.conversationRunner.sendFeatureOrQueue(turn)
  if ((result as { queued?: boolean }).queued)
    announceMessageQueueChange({ broadcast: route.broadcast })
  return result
}
