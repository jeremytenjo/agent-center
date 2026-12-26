import {
  removeAgentWorktree,
  featureAgentWorktreeBranch,
} from '../../../core/agents/agentWorktrees/agentWorktrees'
import { rm } from 'node:fs/promises'
import {
  deleteAgentConversation,
  updateAgentConversation,
  updateAgentConversationInbox,
  type AgentConversationInboxAction,
} from '../../../core/agents/agentConversations/agentConversations'
import {
  answerPendingQuestion,
  type AnswerQuestionArgs,
} from './utils/answerPendingQuestion/answerPendingQuestion'
import { appendAgentConversationMessages } from '../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { recordQuestionAnswers } from '../../../core/agents/questionAnswers/questionAnswers'
import { codexUserInputResult } from '../codexAppServer/userInputRequest/userInputRequest'
import {
  type ConversationRunnerProps,
  createConversationRunnerState,
} from './conversationRunnerState/conversationRunnerState'
import { inspectConversation } from './inspectConversation/inspectConversation'
import { sendConversationTurn } from './sendConversationTurn/sendConversationTurn'
import { nameFromHeldMessage } from './nameFromHeldMessage/nameFromHeldMessage'
import { respondToConversationApproval } from './respondToConversationApproval/respondToConversationApproval'
import { stopConversationTurn } from './stopConversationTurn/stopConversationTurn'

/**
 * Runs a generic agent conversation at the repository root with the snapshot
 * prompt, model, and effort. It has no feature briefing, Agent Center CLI, or
 * approval surface: a custom prompt is configuration, not a permission boundary.
 */
export function createConversationRunner(props: ConversationRunnerProps) {
  const state = createConversationRunnerState(props)
  const { dshJobs, claudePool, codexClients, enqueueSettle, readQuestion } = state

  return {
    rename: async (args: { conversationId: string; title: string }) => {
      const conversation = await enqueueSettle(() =>
        updateAgentConversation({
          root: props.root,
          id: args.conversationId,
          input: { title: args.title },
        }),
      )
      return { conversation }
    },
    nameFromHeldMessage: (args: Parameters<typeof nameFromHeldMessage>[1]) =>
      nameFromHeldMessage(state, args),
    inbox: async (args: {
      conversationId: string
      action: AgentConversationInboxAction
    }) => {
      const conversation = await enqueueSettle(() =>
        updateAgentConversationInbox({
          root: props.root,
          id: args.conversationId,
          action: args.action,
        }),
      )
      return { conversation }
    },
    remove: async (args: { conversationId: string }) => {
      if (
        dshJobs.get(args.conversationId)?.busy ||
        codexClients.get(args.conversationId)?.busy
      ) {
        throw new Error('This conversation is still responding. Stop it before deleting.')
      }
      claudePool.stop({ key: args.conversationId })
      const removed = await enqueueSettle(() =>
        deleteAgentConversation({ root: props.root, id: args.conversationId }),
      )
      await removeAgentWorktree({
        root: props.root,
        featureId: 'conversations',
        agentId: args.conversationId,
        branch: featureAgentWorktreeBranch({
          featureId: 'conversations',
          agentId: args.conversationId,
        }),
        force: true,
      })
      dshJobs.delete(args.conversationId)
      codexClients.delete(args.conversationId)
      return removed
    },
    inspect: (args: Parameters<typeof inspectConversation>[1]) =>
      inspectConversation(state, args),

    send: (args: Parameters<typeof sendConversationTurn>[1]) =>
      sendConversationTurn(state, args),

    respondToApproval: (args: Parameters<typeof respondToConversationApproval>[1]) =>
      respondToConversationApproval(state, args),
    answerQuestion: async (args: AnswerQuestionArgs) => {
      const client = codexClients.get(args.conversationId)
      if (client?.pendingQuestion?.id === args.questionId) {
        const pending = client.pendingQuestion
        client.pendingQuestion = null
        const { result } = codexUserInputResult({
          question: pending,
          answer: args.answer,
        })
        client.child.stdin.write(`${JSON.stringify({ id: pending.requestId, result })}\n`)
        const record = recordQuestionAnswers({ question: pending, answer: args.answer })
        await enqueueSettle(() =>
          appendAgentConversationMessages({
            root: props.root,
            id: args.conversationId,
            activitySession: client.activity?.session(),
            messages: [
              { role: 'user', ...record, ...(args.handoff && { handoff: args.handoff }) },
            ],
          }),
        ).catch(() => undefined)
        return { ok: true }
      }
      const job = dshJobs.get(args.conversationId)
      return answerPendingQuestion({
        root: props.root,
        args,
        directory: job?.questionDirectory,
        question: await readQuestion({ directory: job?.questionDirectory }),
        activitySession: job?.activity.session(),
        enqueueSettle,
      })
    },

    stop: (args: { conversationId: string }) => stopConversationTurn(state, args),

    busy: (args: { conversationId: string }): boolean =>
      Boolean(
        dshJobs.get(args.conversationId)?.busy ||
        codexClients.get(args.conversationId)?.busy,
      ),

    close: (): void => {
      claudePool.close()
      dshJobs.forEach((job) => {
        if (job.busy) job.activity.finish({ status: 'interrupted' })
        job.child.kill()
        job.turnDirectories.forEach((directory) => {
          void rm(directory, { recursive: true, force: true }).catch(() => undefined)
        })
      })
      dshJobs.clear()
      codexClients.forEach((client) => {
        if (client.busy) client.activity?.finish({ status: 'interrupted' })
        client.child.kill()
      })
      codexClients.clear()
    },
  }
}

export type ConversationRunner = ReturnType<typeof createConversationRunner>
