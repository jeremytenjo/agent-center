import { projectDataDirectory } from '../../../../core/storage/projectDataDirectory/projectDataDirectory'
import { join } from 'node:path'

import {
  getAgentConversation,
  updateAgentConversation,
  updateAgentConversationRuntime,
} from '../../../../core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import {
  readAgentModelSettings,
  settingsView,
} from '../../../../core/agents/agentModelSettings/agentModelSettingsStore/agentModelSettingsStore'
import {
  cheapestFallbackModel,
  fallbackEffort,
  isOutOfCreditsFailure,
  listedFallbackModel,
} from '../../../../modules/providers/core/modelFallback/modelFallback'
import type { AgentConversation } from '../../../../schemas/agentType.schema'
import type { AgentModelConfig } from '../../../../schemas/agentModel.schema'
import { createRuntimeActivity } from '../../runtimeActivity/runtimeActivity'
import type { ConversationRunnerState } from '../conversationRunnerState/conversationRunnerState'
import { dispatchConversationTurn } from '../sendConversationTurn/sendConversationTurn'

/** Recent messages handed to a model that starts without the old session. */
const CONTEXT_MESSAGES = 12
const CONTEXT_MESSAGE_CHARS = 2_000

/**
 * The providers that ran out of credits for each conversation's current
 * message, so one message moves at most once to each provider.
 */
export type FallbackAttempts = Map<string, { messageId: string; providers: Set<string> }>

/**
 * After a turn failed because its model ran out of credits, moves the
 * conversation to the cheapest connected model of another provider and runs
 * the person's last message again there. The thread says which model took
 * over. Does nothing for other failures or when no other model can run.
 */
export async function retryOnCheaperModel(
  state: ConversationRunnerState,
  args: { conversationId: string; failure: string },
): Promise<void> {
  if (!isOutOfCreditsFailure({ text: args.failure })) return
  const { props, enqueueSettle } = state
  const conversation = await getAgentConversation({
    root: props.root,
    id: args.conversationId,
  })
  const lastUser = [...conversation.messages]
    .reverse()
    .find((message) => message.role === 'user' && !message.answers)
  if (!lastUser) return
  const { settings } = await readAgentModelSettings({ root: props.root })
  const failed = settings.models.find((model) => model.id === conversation.modelId)
  if (!failed) return
  const previous = state.fallbackAttempts.get(conversation.id)
  const providers =
    previous?.messageId === lastUser.id ? previous.providers : new Set<string>()
  providers.add(failed.providerName)
  state.fallbackAttempts.set(conversation.id, { messageId: lastUser.id, providers })

  // Settings that never listed their providers treat every provider as connected.
  const { configuredProviders } = settingsView({ settings })
  const usable = settings.models.filter(
    (model) =>
      (!configuredProviders.length || configuredProviders.includes(model.providerName)) &&
      state.readinessFor(model) === null,
  )
  const { choice } = nextFallback({
    fallbacks: settings.typeFallbacks[conversation.typeId] ?? [],
    models: usable,
    excludeProviders: providers,
    effort: conversation.effort,
  })
  if (!choice) return
  const { model: next, effort, listed } = choice
  const moved = await enqueueSettle(async () => {
    await updateAgentConversation({
      root: props.root,
      id: conversation.id,
      input: { modelId: next.id, effort },
    })
    await appendAgentConversationMessages({
      root: props.root,
      id: conversation.id,
      messages: [
        {
          role: 'agent',
          text: `${failed.label} ran out of credits, so this conversation moved to ${next.label}, ${listed ? 'the next fallback model for this agent type' : 'the cheapest model available'}. Sending your last message again.`,
        },
      ],
    })
    // The notice ends the failed turn; the retry is a new one.
    return updateAgentConversationRuntime({
      root: props.root,
      id: conversation.id,
      patch: { workingSince: new Date().toISOString() },
    })
  })
  const resolved = await state.resolveConversation(moved.id)
  const activity = createRuntimeActivity({
    root: props.root,
    model: resolved.model,
    identity: {
      agentId: moved.id,
      conversationId: moved.id,
      agentTypeId: moved.typeId,
      workspaceId: moved.workspaceBranch ?? moved.workspaceId,
    },
  })
  const attachmentDirectory = join(
    projectDataDirectory({ root: props.root }),
    'conversation-attachments',
    moved.id,
  )
  const attachments = lastUser.attachments ?? []
  await dispatchConversationTurn(state, {
    activity,
    resolved,
    message: retryMessage({
      conversation,
      lastUser,
      failed,
      next,
      attachments: attachments.map((file) => ({
        name: file.name,
        path: join(attachmentDirectory, file.id),
      })),
    }),
    ...(attachments.length ? { attachmentDirectory } : {}),
  }).catch(() => undefined)
}

/**
 * The model a conversation moves to: the next usable entry in its agent type's
 * fallback list when the type has one, else the cheapest usable model.
 */
export function nextFallback(props: {
  fallbacks: { modelId: string; effort: string }[]
  models: AgentModelConfig[]
  excludeProviders: ReadonlySet<string>
  effort: string
}): { choice: { model: AgentModelConfig; effort: string; listed: boolean } | null } {
  if (props.fallbacks.length) {
    const listed = listedFallbackModel(props)
    return { choice: listed ? { ...listed, listed: true } : null }
  }
  const model = cheapestFallbackModel(props)
  return {
    choice: model
      ? { model, effort: fallbackEffort({ model, effort: props.effort }), listed: false }
      : null,
  }
}

/**
 * The person's last message for the new model. A model on another runtime
 * cannot resume the old session, so it also gets the recent conversation.
 */
export function retryMessage(props: {
  conversation: AgentConversation
  lastUser: AgentConversation['messages'][number]
  failed: AgentModelConfig
  next: AgentModelConfig
  attachments: { name: string; path: string }[]
}): string {
  const { conversation, lastUser } = props
  const attached = props.attachments.map(
    (file) => `Attached file ${file.name}: ${file.path}`,
  )
  if (props.failed.runtime === props.next.runtime)
    return [lastUser.text, ...attached].filter(Boolean).join('\n')
  const index = conversation.messages.indexOf(lastUser)
  const earlier = conversation.messages
    .slice(0, index)
    .filter((message) => message.role !== 'error' && message.text.trim())
    .slice(-CONTEXT_MESSAGES)
    .map(
      (message) =>
        `${message.role === 'user' ? 'Person' : 'Agent'}: ${message.text.trim().slice(0, CONTEXT_MESSAGE_CHARS)}`,
    )
  const message = [lastUser.text, ...attached].filter(Boolean).join('\n')
  if (!earlier.length) return message
  return [
    `This conversation moved to you from ${props.failed.label}, which ran out of credits. It may have changed files before it stopped, so check the current state and continue from there instead of redoing finished work. The recent conversation, for context:`,
    '',
    ...earlier,
    '',
    'The person’s latest message, which you now answer:',
    message,
  ].join('\n')
}
