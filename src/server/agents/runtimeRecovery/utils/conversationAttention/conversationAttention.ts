import type { createAgentRunner } from '../../../agentRunner/agentRunner'
import type { createConversationRunner } from '../../../conversationRunner/conversationRunner'

type ConversationRunner = ReturnType<typeof createConversationRunner>
type AgentRunner = ReturnType<typeof createAgentRunner>

export type ConversationAttention = {
  /** The conversation id, or the feature agent's id when `feature` is set. */
  conversationId: string
  /** Set for a feature agent: where its chat lives, and its name. */
  feature?: { featureId: string; agentId: string; agentName: string }
  approval: { id: string; title: string } | null
  question: { id: string; text: string } | null
}

type Pending = {
  approval?: { id: string; title: string } | null
  question?: { id: string; questions: unknown[] } | null
}

const firstQuestionText = (questions: unknown[]): string => {
  const first = questions[0] as { question?: unknown; header?: unknown } | undefined
  const text = typeof first?.question === 'string' ? first.question : first?.header
  return typeof text === 'string' && text.trim()
    ? text.trim()
    : 'The agent has a question.'
}

const pendingOf = (
  state: Pending,
): Pick<ConversationAttention, 'approval' | 'question'> | null =>
  state.approval || state.question
    ? {
        approval: state.approval
          ? { id: state.approval.id, title: state.approval.title }
          : null,
        question: state.question
          ? { id: state.question.id, text: firstQuestionText(state.question.questions) }
          : null,
      }
    : null

/**
 * The running conversations and feature agents that wait for the person: a
 * provider approval or a native question. Read by the desktop host's phone
 * push watcher through the supervisor socket; it only reads, and never
 * answers anything.
 */
export async function conversationAttention(props: {
  conversations: Pick<ConversationRunner, 'inspect'>
  activeConversationIds: string[]
  features?: Pick<AgentRunner, 'inspectFeature'>
  activeFeatureAgents?: { featureId: string; agentId: string }[]
}): Promise<{ conversations: ConversationAttention[] }> {
  const conversations = props.activeConversationIds.map(async (conversationId) => {
    try {
      const pending = pendingOf(
        (await props.conversations.inspect({ conversationId })) as Pending,
      )
      return pending ? { conversationId, ...pending } : null
    } catch {
      return null
    }
  })
  const features = (props.activeFeatureAgents ?? []).map(async (agent) => {
    try {
      const state = (await props.features?.inspectFeature(agent)) as
        | (Pending & { agent?: { name?: string } })
        | undefined
      const pending = state ? pendingOf(state) : null
      if (!pending) return null
      return {
        conversationId: agent.agentId,
        feature: {
          featureId: agent.featureId,
          agentId: agent.agentId,
          agentName: state?.agent?.name ?? 'Feature agent',
        },
        ...pending,
      }
    } catch {
      return null
    }
  })
  const states = await Promise.all([...conversations, ...features])
  return {
    conversations: states.filter(
      (state): state is ConversationAttention => state !== null,
    ),
  }
}
