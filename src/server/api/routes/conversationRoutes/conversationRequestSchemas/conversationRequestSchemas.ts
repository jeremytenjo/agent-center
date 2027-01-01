import { z } from 'zod'
import { readAgentModelSettings } from '../../../../../core/agents/agentModelSettings/agentModelSettings'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { pendingAttachmentSchema } from '../../../../agents/attachments/attachments'

export const updateAgentConversationModelBodySchema = z
  .object({
    modelId: z.string().trim().min(1).max(80).optional(),
    effort: z.string().trim().min(1).max(40).optional(),
  })
  .strict()
  .refine((value) => value.modelId !== undefined || value.effort !== undefined, {
    message: 'Choose a model or effort.',
  })

export const agentConversationMessageBodySchema = z
  .object({
    message: z.string().trim().max(12_000),
    attachments: z.array(pendingAttachmentSchema).optional(),
    /** Queue the message behind waiting ones, or while the agent is busy, instead of refusing it. */
    queueIfBusy: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Boolean(value.message || value.attachments?.length))

export async function resolveEnabledAgentModel(props: { root: string; modelId: string }) {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === props.modelId && candidate.enabled,
  )
  if (!model) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `The model "${props.modelId}" is not enabled in Agent Center model settings.`,
    })
  }
  return model
}

export function assertSupportedEffort(props: {
  model: Awaited<ReturnType<typeof resolveEnabledAgentModel>>
  effort: string
}): void {
  const efforts = props.model.efforts?.length
    ? props.model.efforts
    : ['low', 'medium', 'high']
  if (!efforts.includes(props.effort)) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `This model supports ${efforts.join(', ')} effort.`,
    })
  }
}
