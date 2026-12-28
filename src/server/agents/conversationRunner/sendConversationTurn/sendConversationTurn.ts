import {
  type ConversationRunnerState,
  errorMessage,
} from '../conversationRunnerState/conversationRunnerState'
import type { ConversationHandoffMarker } from '../../../../schemas/handoff.schema'
import { isSetupConversation } from '../utils/isSetupConversation/isSetupConversation'
import { appendAgentConversationMessages } from '../../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { providerSetupMessage } from '../../../../modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import { deriveConversationTitle } from '../../../../modules/conversations/core/conversationTitle/conversationTitle'
import {
  createRuntimeActivity,
  type RuntimeActivity,
} from '../../runtimeActivity/runtimeActivity'
import { refineConversationTitle } from '../utils/refineConversationTitle'
import { SETUP_ASSISTANT_AGENT_TYPE_PROMPT } from '../../../../schemas/agentType.schema'
import { createAgentModelConnection } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { CodexSignInRequiredError } from '../utils/startCodexClient/startCodexClient'
import type { PendingAttachment } from '../../attachments/attachments'
import { getEmailTurnContext } from '../../../../modules/email/core/getEmailTurnContext/getEmailTurnContext'
import { recordUserTurn } from './utils/recordUserTurn/recordUserTurn'

export async function sendConversationTurn(
  state: ConversationRunnerState,
  args: {
    conversationId: string
    message: string
    attachments?: PendingAttachment[]
    /** Marks a message Agent Center delivered for a handoff, so it is never shown as typed by the human. */
    handoff?: ConversationHandoffMarker
  },
): Promise<{ delivered: boolean }> {
  const {
    props,
    resolveConversation,
    readinessFor,
    enqueueSettle,
    dshJobs,
    codexClients,
  } = state

  const message = args.message.trim()
  if (!message && !args.attachments?.length)
    throw new Error('Write a message or attach a file before sending.')
  const resolved = await resolveConversation(args.conversationId)
  const readiness = readinessFor(resolved.model)
  const setupConversation = isSetupConversation(resolved.conversation)
  if (readiness && !setupConversation) throw new Error(readiness)
  // A new project has no provider yet. The setup assistant answers with the
  // steps to connect one instead of failing with a runtime error.
  const replyWithProviderSteps = async (): Promise<{ delivered: boolean }> => {
    await enqueueSettle(() =>
      appendAgentConversationMessages({
        root: props.root,
        id: args.conversationId,
        messages: [
          ...(readiness ? [{ role: 'user' as const, text: message }] : []),
          {
            role: 'agent' as const,
            text: providerSetupMessage.text,
            ctas: providerSetupMessage.ctas,
          },
        ],
      }),
    )
    return { delivered: false }
  }
  if (readiness && setupConversation) {
    if (!message) throw new Error('Write a message before sending.')
    return replyWithProviderSteps()
  }
  const firstUserMessage =
    !resolved.conversation.title &&
    !resolved.conversation.messages.some((item) => item.role === 'user')
  const derivedTitle = firstUserMessage
    ? deriveConversationTitle({ message, attachments: args.attachments })
    : undefined
  if (
    dshJobs.get(args.conversationId)?.busy ||
    codexClients.get(args.conversationId)?.busy
  ) {
    throw new Error('This conversation is still responding. Try again when it finishes.')
  }
  const activity = createRuntimeActivity({
    root: props.root,
    model: resolved.model,
    identity: {
      agentId: resolved.conversation.id,
      conversationId: resolved.conversation.id,
      agentTypeId: resolved.conversation.typeId,
      workspaceId:
        resolved.conversation.workspaceBranch ?? resolved.conversation.workspaceId,
    },
  })
  const { attachments, directory } = await recordUserTurn({
    state,
    args,
    message,
    derivedTitle,
    activity,
  })
  // The first line is a placeholder until a model names the conversation.
  if (derivedTitle)
    void refineConversationTitle({
      root: props.root,
      conversationId: args.conversationId,
      placeholder: derivedTitle,
      message,
      ...(args.attachments ? { attachments: args.attachments } : {}),
      settle: enqueueSettle,
    })
  const legacySetupConversation =
    resolved.conversation.typeId === 'task' &&
    resolved.conversation.title === 'Project setup'
  const agentMessage = [
    // Older setup conversations used the Task type and snapshot the task
    // prompt, so keep the setup guidance for them. The built-in setup type
    // carries this prompt in its own system prompt.
    ...(legacySetupConversation ? [SETUP_ASSISTANT_AGENT_TYPE_PROMPT] : []),
    message,
    ...attachments.map((file) => `Attached file ${file.name}: ${file.path}`),
  ]
    .filter(Boolean)
    .join('\n')
  try {
    return await dispatchConversationTurn(state, {
      activity,
      resolved,
      message: agentMessage,
      attachmentDirectory: attachments.length ? directory : undefined,
    })
  } catch (error) {
    if (setupConversation && error instanceof CodexSignInRequiredError)
      return replyWithProviderSteps()
    throw error
  }
}

/**
 * Runs one turn on the conversation's model: Codex through its app server,
 * every other runtime per turn. A turn that cannot start is recorded in the
 * thread as an error, except a setup conversation's Codex sign-in, which the
 * caller answers with the provider steps.
 */
export async function dispatchConversationTurn(
  state: ConversationRunnerState,
  args: {
    activity: RuntimeActivity
    resolved: Awaited<ReturnType<ConversationRunnerState['resolveConversation']>>
    message: string
    attachmentDirectory?: string
  },
): Promise<{ delivered: boolean }> {
  const { props, enqueueSettle, sendDsh, sendCodex } = state
  const { activity, resolved } = args
  try {
    const connection = createAgentModelConnection({
      model: resolved.model,
      commandOverride: props.command,
      dshCommandOverride: props.dshCommand,
    })
    const subject = resolved.conversation.subject
    const { context } =
      subject?.kind === 'email'
        ? await getEmailTurnContext({ root: props.root, subject })
        : {}
    const message = context
      ? `${context}\n\nUser request:\n${args.message}`
      : args.message
    if (resolved.model.runtime !== 'codex') {
      return await sendDsh({
        activity,
        conversation: resolved.conversation,
        model: resolved.model,
        message,
        connection,
        attachmentDirectory: args.attachmentDirectory,
      })
    }
    return await sendCodex({
      activity,
      conversation: resolved.conversation,
      model: resolved.model,
      message,
      connection,
    })
  } catch (error) {
    activity.finish({ status: 'failed' })
    if (
      error instanceof CodexSignInRequiredError &&
      isSetupConversation(resolved.conversation)
    )
      throw error
    await enqueueSettle(() =>
      appendAgentConversationMessages({
        root: props.root,
        id: resolved.conversation.id,
        messages: [{ role: 'error', text: errorMessage(error) }],
      }),
    ).catch(() => undefined)
    throw error
  }
}
