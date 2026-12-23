import {
  removeAgentWorktree,
  featureAgentWorktreeBranch,
} from '../../../core/agents/agentWorktrees/agentWorktrees'

import { rm } from 'node:fs/promises'

import {
  deleteAgentConversation,
  getAgentConversation,
  updateAgentConversation,
  updateAgentConversationInbox,
  updateAgentConversationRuntime,
  type AgentConversationInboxAction,
} from '../../../core/agents/agentConversations/agentConversations'

import { deriveConversationTitle } from '../../../modules/conversations/core/conversationTitle/conversationTitle'
import { refineConversationTitle } from './utils/refineConversationTitle'

import {
  answerPendingQuestion,
  type AnswerQuestionArgs,
} from './utils/answerPendingQuestion/answerPendingQuestion'

import {
  type ConversationRunnerProps,
  createConversationRunnerState,
} from './conversationRunnerState/conversationRunnerState'
import { inspectConversation } from './inspectConversation/inspectConversation'
import { sendConversationTurn } from './sendConversationTurn/sendConversationTurn'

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
    /**
     * Names an untitled conversation from a first message the server is holding
     * (for example while another agent uses the shared checkout), so it does not
     * read as untitled until the message is delivered.
     */
    nameFromHeldMessage: async (args: {
      conversationId: string
      message: string
      attachments?: { name: string }[]
    }): Promise<void> => {
      const message = args.message.trim()
      const placeholder = deriveConversationTitle({
        message,
        ...(args.attachments ? { attachments: args.attachments } : {}),
      })
      if (!placeholder) return
      const named = await enqueueSettle(async () => {
        const conversation = await getAgentConversation({
          root: props.root,
          id: args.conversationId,
        })
        if (conversation.title || conversation.messages.some((m) => m.role === 'user'))
          return false
        await updateAgentConversation({
          root: props.root,
          id: args.conversationId,
          input: { title: placeholder },
        })
        return true
      })
      if (named)
        void refineConversationTitle({
          root: props.root,
          conversationId: args.conversationId,
          placeholder,
          message,
          ...(args.attachments ? { attachments: args.attachments } : {}),
          settle: enqueueSettle,
        })
    },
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

    respondToApproval: async (args: {
      conversationId: string
      approvalId: string
      decision: 'accept' | 'acceptForSession' | 'decline'
    }) => {
      const job = dshJobs.get(args.conversationId)
      if (
        job?.busy &&
        job.antigravity?.respondToApproval({
          id: args.approvalId,
          decision: args.decision,
        }).answered
      ) {
        job.activity.resolveApproval({ id: args.approvalId, decision: args.decision })
        return { ok: true }
      }
      const client = codexClients.get(args.conversationId)
      const approval = client?.approvals.find((item) => item.id === args.approvalId)
      if (!client || !approval) throw new Error('This approval is no longer pending.')
      const result =
        approval.kind === 'permissions'
          ? args.decision === 'decline'
            ? { permissions: {}, scope: 'turn' }
            : {
                permissions: approval.permissions ?? {},
                scope: args.decision === 'acceptForSession' ? 'session' : 'turn',
              }
          : { decision: args.decision }
      client.child.stdin.write(`${JSON.stringify({ id: approval.requestId, result })}\n`)
      client.approvals = client.approvals.filter((item) => item.id !== args.approvalId)
      client.activity?.resolveApproval({ id: approval.id, decision: args.decision })
      return { ok: true }
    },
    answerQuestion: async (args: AnswerQuestionArgs) => {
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

    stop: async (args: { conversationId: string }): Promise<{ stopped: boolean }> => {
      const job = dshJobs.get(args.conversationId)
      if (job?.busy) {
        job.stopped = true
        if (job.antigravity) job.antigravity.stop()
        else job.child.kill()
        await enqueueSettle(() =>
          updateAgentConversationRuntime({
            root: props.root,
            id: args.conversationId,
            patch: { workingSince: null },
          }),
        )
        return { stopped: true }
      }
      const client = codexClients.get(args.conversationId)
      if (!client?.busy) throw new Error('This conversation is not running.')
      if (!client.threadId)
        throw new Error('The conversation is still starting; try again in a moment.')
      const turnStart = client.turnStart
      if (!client.turnId && turnStart) await turnStart
      if (!client.busy || !turnStart || client.turnStart !== turnStart)
        return { stopped: false }
      const turnId = client.turnId
      if (!turnId) throw new Error('Codex did not return the ID of the active turn.')
      client.stopped = true
      try {
        await client.call('turn/interrupt', { threadId: client.threadId, turnId })
      } catch (error) {
        client.stopped = false
        throw error
      }
      await enqueueSettle(() =>
        updateAgentConversationRuntime({
          root: props.root,
          id: args.conversationId,
          patch: { workingSince: null },
        }),
      )
      return { stopped: true }
    },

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
