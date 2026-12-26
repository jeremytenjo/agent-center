import {
  type ConversationRunnerState,
  errorMessage,
  keepsAfterTurn,
} from '../conversationRunnerState/conversationRunnerState'
import type { ConversationInspection } from '../conversationRunnerTypes'
import {
  getAgentConversation,
  updateAgentConversationRuntime,
} from '../../../../core/agents/agentConversations/agentConversations'
import type { AgentModelConfig } from '../../../../schemas/agentModel.schema'
import { providerActivityItems } from '../../providerEvents/providerEvents'
import { toPublicPendingQuestion } from '../../codexAppServer/userInputRequest/userInputRequest'

export async function inspectConversation(
  state: ConversationRunnerState,
  args: {
    conversationId: string
  },
): Promise<ConversationInspection> {
  const {
    props,
    resolveConversation,
    readinessFor,
    enqueueSettle,
    dshJobs,
    codexClients,
    readQuestion,
  } = state

  let conversation = await getAgentConversation({
    root: props.root,
    id: args.conversationId,
  })
  const job = dshJobs.get(args.conversationId)
  const client = codexClients.get(args.conversationId)
  const busy = Boolean(job?.busy || client?.busy)
  const progress = job?.busy ? job.progress : client?.busy ? client.progress : ''
  let runtimeError: string | null = null
  let runtime: AgentModelConfig['runtime'] | null = null
  try {
    const resolved = await resolveConversation(args.conversationId)
    conversation = {
      ...conversation,
      modelId: resolved.conversation.modelId,
      effort: resolved.conversation.effort,
    }
    runtime = resolved.model.runtime
    runtimeError = readinessFor(resolved.model)
  } catch (error) {
    runtimeError = errorMessage(error)
  }
  // A working state with no live job means the previous server stopped
  // mid-turn. Surface it as idle instead of leaving the UI spinning.
  if (!busy && conversation.workingSince) {
    conversation = await enqueueSettle(() =>
      updateAgentConversationRuntime({
        root: props.root,
        id: args.conversationId,
        patch: { workingSince: null },
      }),
    )
  }
  return {
    conversation,
    busy,
    progress,
    runtimeError,
    approval: job?.antigravity?.approval().approval ?? client?.approvals[0] ?? null,
    question:
      (await readQuestion({ directory: job?.questionDirectory })) ??
      toPublicPendingQuestion({ question: client?.pendingQuestion }).question,
    model: conversation.modelId,
    runtime,
    activities: providerActivityItems({
      activities: job
        ? job.busy
          ? job.activities
          : job.activities.filter(keepsAfterTurn)
        : client
          ? client.busy
            ? client.activities
            : client.activities.filter(keepsAfterTurn)
          : [],
    }).items,
  }
}
