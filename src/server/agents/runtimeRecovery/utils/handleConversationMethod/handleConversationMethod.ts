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
      const state = await conversations.inspect({ conversationId })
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
      void workspace.drainQueue()
      return stopped
    }
    if (genericActive.has(conversationId) || conversations.busy({ conversationId }))
      throw new AgentCenterError({
        code: ERROR_CODES.conflict,
        message: 'This conversation is still responding. Try again when it finishes.',
      })
    if (method === 'conversationContinueQueued')
      return workspace.continueQueued({ conversationId })
    return workspace.sendOrQueue({
      conversationId,
      message: String(args.message ?? ''),
      attachments: args.attachments as { name: string; data: string }[] | undefined,
    })
  })
}
