import { rm } from 'node:fs/promises'

import {
  ERROR_CODES,
  AgentCenterError,
} from '../../../../../core/errors/AgentCenterError'
import type { createConversationRunner } from '../../../conversationRunner/conversationRunner'
import {
  journalFor,
  readJournal,
  saveJournal,
  transition,
  type Journal,
} from '../../runtimeJournal/runtimeJournal'
import type { createWorkspaceCoordinator } from '../workspaceCoordination/workspaceCoordination'
import type { MessageQueueCoordinator } from '../messageQueueCoordination/messageQueueCoordination'

type ConversationRunner = ReturnType<typeof createConversationRunner>
type WorkspaceCoordinator = ReturnType<typeof createWorkspaceCoordinator>

export type ConversationMethodName =
  | 'conversationInspect'
  | 'conversationSend'
  | 'conversationContinueQueued'
  | 'conversationStop'
  | 'conversationRename'
  | 'conversationInbox'
  | 'conversationDelete'
  | 'conversationAnswerQuestion'
  | 'conversationRespondApproval'

export async function handleConversationMethod(props: {
  root: string
  method: ConversationMethodName
  args: Record<string, unknown>
  conversations: ConversationRunner
  genericActive: Map<string, { journal: Journal; baseline: number }>
  workspace: WorkspaceCoordinator
  withAgentLock: <T>(id: string, action: () => Promise<T>) => Promise<T>
  isProcessAlive: (pid: number) => boolean
  stopConversation: (conversationId: string) => Promise<unknown>
  onConversationRetired: (args: {
    conversationId: string
    reason: 'archived' | 'deleted'
  }) => Promise<void>
  messageQueue: MessageQueueCoordinator
}): Promise<unknown> {
  const { root, method, args, conversations, genericActive, workspace } = props
  const conversationId = String(args.conversationId ?? '')
  return props.withAgentLock(`conversation/${conversationId}`, async () => {
    let journal = await readJournal({
      root,
      featureId: '@conversation',
      agentId: conversationId,
    })
    const uncertain = Boolean(
      journal &&
      ['starting', 'running'].includes(journal.status) &&
      journal.ownerPid !== process.pid &&
      props.isProcessAlive(journal.ownerPid),
    )
    if (
      journal &&
      ['starting', 'running'].includes(journal.status) &&
      journal.ownerPid !== process.pid &&
      !uncertain
    ) {
      journal = transition(journal, 'interrupted')
      await saveJournal({ root, journal })
    }
    if (method === 'conversationInspect') {
      const inspected = await conversations.inspect({ conversationId })
      const queued = await props.messageQueue.view({
        kind: 'conversation',
        conversationId,
      })
      const state = { ...inspected, messageQueue: queued }
      const waiting = await workspace.waitingFor(conversationId)
      const withWaiting = waiting.waitingReason ? { ...state, ...waiting } : state
      if (uncertain)
        return {
          ...withWaiting,
          busy: false,
          ownershipUncertain: true,
          runtimeError:
            'An earlier agent process may still be running. Wait for it to exit before sending another message.',
        }
      const entry = genericActive.get(conversationId)
      if (entry && !state.busy) {
        const result = state.conversation.messages
          .slice(entry.baseline)
          .filter((item) => item.role === 'agent' || item.role === 'error')
          .at(-1)
        if (!result)
          return { ...withWaiting, busy: true, progress: 'Finishing response…' }
        await saveJournal({
          root,
          journal: transition(
            entry.journal,
            result.role === 'agent' ? 'completed' : 'failed',
          ),
        })
        genericActive.delete(conversationId)
        void workspace.drainQueue()
      }
      if (journal?.status === 'interrupted' && !state.busy)
        return {
          ...withWaiting,
          runtimeError:
            'The previous agent run was interrupted. Check its work before sending another message.',
        }
      return withWaiting
    }
    if (method === 'conversationRename')
      return conversations.rename({ conversationId, title: String(args.title ?? '') })
    if (method === 'conversationInbox') {
      const result = await conversations.inbox({
        conversationId,
        action: args.action as Parameters<typeof conversations.inbox>[0]['action'],
      })
      if (args.action === 'archive') {
        await props.onConversationRetired({ conversationId, reason: 'archived' })
        await workspace.onConversationRetired(conversationId)
      }
      return result
    }
    if (method === 'conversationDelete') {
      if (genericActive.has(conversationId))
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message: 'This conversation is still responding. Stop it before deleting.',
        })
      await props.onConversationRetired({ conversationId, reason: 'deleted' })
      await workspace.onConversationRetired(conversationId)
      const removed = await conversations.remove({ conversationId })
      await rm(journalFor(root, '@conversation', conversationId), { force: true }).catch(
        () => undefined,
      )
      return removed
    }
    if (uncertain)
      throw new Error(
        'An earlier agent process may still own this conversation. Wait for it to exit before continuing.',
      )
    if (method === 'conversationAnswerQuestion')
      return conversations.answerQuestion({
        conversationId,
        questionId: String(args.questionId ?? ''),
        answer: args.answer,
      })
    if (method === 'conversationRespondApproval')
      return conversations.respondToApproval({
        conversationId,
        approvalId: String(args.approvalId ?? ''),
        decision: args.decision as 'accept' | 'acceptForSession' | 'decline',
      })
    if (method === 'conversationStop') {
      const stopped = await props.stopConversation(conversationId)
      await props.messageQueue.pause({ kind: 'conversation', conversationId }, 'Stopped')
      void workspace.drainQueue()
      return stopped
    }
    return sendConversationMessage({
      method,
      conversationId,
      args,
      busy: () =>
        genericActive.has(conversationId) || conversations.busy({ conversationId }),
      workspace,
      messageQueue: props.messageQueue,
    })
  })
}

/**
 * Sends a message or continues a held turn, refusing while the conversation
 * responds. A typed message sent with `queueIfBusy` queues instead.
 */
function sendConversationMessage(props: {
  method: ConversationMethodName
  conversationId: string
  args: Record<string, unknown>
  busy: () => boolean
  workspace: WorkspaceCoordinator
  messageQueue: MessageQueueCoordinator
}): Promise<unknown> {
  const { conversationId, args, workspace } = props
  const assertIdle = (): void => {
    if (props.busy())
      throw new AgentCenterError({
        code: ERROR_CODES.conflict,
        message: 'This conversation is still responding. Try again when it finishes.',
      })
  }
  const send = () =>
    workspace.sendOrQueue({
      conversationId,
      message: String(args.message ?? ''),
      attachments: args.attachments as { name: string; data: string }[] | undefined,
    })
  const queueable = props.method === 'conversationSend' && queueIfBusy(args)
  if (queueable)
    return props.messageQueue.sendOrQueue(
      { kind: 'conversation', conversationId },
      queueable,
      async () => {
        assertIdle()
        return send()
      },
    )
  assertIdle()
  if (props.method === 'conversationContinueQueued')
    return workspace.continueQueued({ conversationId })
  return send()
}

/**
 * A typed message that may wait in the message queue when the agent is busy
 * (`queueIfBusy`), as the queue stores it. Only uploaded attachments can wait;
 * a message with inline ones is sent or refused as before.
 */
export function queueIfBusy(
  args: Record<string, unknown>,
): { text: string; attachments: { name: string; uploadId: string }[] } | null {
  if (args.queueIfBusy !== true) return null
  const attachments = (Array.isArray(args.attachments) ? args.attachments : []) as {
    name?: unknown
    uploadId?: unknown
  }[]
  if (
    !attachments.every(
      (file) => typeof file.name === 'string' && typeof file.uploadId === 'string',
    )
  )
    return null
  return {
    text: String(args.message ?? ''),
    attachments: attachments.map((file) => ({
      name: String(file.name),
      uploadId: String(file.uploadId),
    })),
  }
}
