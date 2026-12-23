import {
  type ConversationRunnerState,
  errorMessage,
} from '../conversationRunnerState/conversationRunnerState'
import type { ConversationHandoffMarker } from '../../../../schemas/handoff.schema'
import { isSetupConversation } from '../utils/isSetupConversation/isSetupConversation'
import { appendAgentConversationMessages } from '../../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { providerSetupMessage } from '../../../../modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import { deriveConversationTitle } from '../../../../modules/conversations/core/conversationTitle/conversationTitle'
import { createRuntimeActivity } from '../../runtimeActivity/runtimeActivity'
import { decodeAttachments } from '../../attachments/attachments'
import { join } from 'node:path'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { updateAgentConversation } from '../../../../core/agents/agentConversations/agentConversations'
import { refineConversationTitle } from '../utils/refineConversationTitle'
import { SETUP_ASSISTANT_AGENT_TYPE_PROMPT } from '../../../../schemas/agentType.schema'
import { createAgentModelConnection } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { CodexSignInRequiredError } from '../utils/startCodexClient/startCodexClient'

export async function sendConversationTurn(
  state: ConversationRunnerState,
  args: {
    conversationId: string
    message: string
    attachments?: { name: string; data: string }[]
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
    sendDsh,
    sendCodex,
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
  const attachments: { id: string; name: string; path: string }[] = []
  const { files: decoded } = decodeAttachments({
    attachments: args.attachments ?? [],
  })
  const directory = join(
    props.root,
    '.agent-center',
    'conversation-attachments',
    args.conversationId,
  )
  try {
    if (decoded.length) await mkdir(directory, { recursive: true, mode: 0o700 })
    for (const file of decoded) {
      const id = randomUUID()
      const path = join(directory, id)
      await writeFile(path, file.data, { mode: 0o600, flag: 'wx' })
      attachments.push({ id, name: file.name, path })
    }
    await enqueueSettle(async () => {
      if (derivedTitle)
        await updateAgentConversation({
          root: props.root,
          id: args.conversationId,
          input: { title: derivedTitle },
        })
      await appendAgentConversationMessages({
        root: props.root,
        id: args.conversationId,
        activitySession: activity.session(),
        messages: [
          {
            role: 'user',
            text: message,
            attachments: attachments.map(({ id, name }) => ({ id, name })),
            ...(args.handoff ? { handoff: args.handoff } : {}),
          },
        ],
      })
    })
  } catch (error) {
    await Promise.all(attachments.map((file) => rm(file.path, { force: true })))
    throw error
  }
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
    const connection = createAgentModelConnection({
      model: resolved.model,
      commandOverride: props.command,
      dshCommandOverride: props.dshCommand,
    })
    if (resolved.model.runtime !== 'codex') {
      return await sendDsh({
        activity,
        conversation: resolved.conversation,
        model: resolved.model,
        message: agentMessage,
        connection,
        attachmentDirectory: attachments.length ? directory : undefined,
      })
    }
    return await sendCodex({
      activity,
      conversation: resolved.conversation,
      model: resolved.model,
      message: agentMessage,
      connection,
    })
  } catch (error) {
    activity.finish({ status: 'failed' })
    if (setupConversation && error instanceof CodexSignInRequiredError)
      return replyWithProviderSteps()
    await enqueueSettle(() =>
      appendAgentConversationMessages({
        root: props.root,
        id: args.conversationId,
        messages: [{ role: 'error', text: errorMessage(error) }],
      }),
    ).catch(() => undefined)
    throw error
  }
}
