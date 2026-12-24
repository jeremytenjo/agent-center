import type {
  ActivityCoverage,
  ActivityEventInput,
  PreservedActivityMessage,
} from '../../../../../schemas/activity.schema'
import { FEATURE_AGENT_TYPE_ID } from '../../../../../schemas/agentType.schema'
import type {
  FeatureAgentMessage,
  FeatureState,
} from '../../../../../schemas/state.schema'
import { normalizeActivityMessage } from '../../../conversationContext/conversationContext'
import { activityKey } from '../../../projectActivity/projectActivity'

type FeatureAgentActivity = {
  events: ActivityEventInput[]
  messages: PreservedActivityMessage[]
  coverage: ActivityCoverage[]
}

/** Agent starts and messages added since the previous state, with their source coverage. */
export function projectFeatureAgentActivity(props: {
  state: FeatureState
  previous?: FeatureState
  sourceKey?: string
  extraMessages?: { agentId: string; messages: FeatureAgentMessage[] }
}): FeatureAgentActivity {
  const result: FeatureAgentActivity = { events: [], messages: [], coverage: [] }
  const previousAgents = new Map(
    props.previous?.featureAgents?.map((agent) => [agent.id, agent]),
  )
  const agents =
    props.state.featureAgents ??
    (props.state.featureAgentMessages?.length
      ? [{ id: 'agent-1', messages: props.state.featureAgentMessages }]
      : [])
  agents.forEach((agent) =>
    projectAgent({
      agent,
      before: previousAgents.get(agent.id),
      state: props.state,
      previous: props.previous,
      sourceKey: props.sourceKey,
      extraMessages: props.extraMessages,
      result,
    }),
  )
  return result
}

type FeatureAgent = NonNullable<FeatureState['featureAgents']>[number]

function projectAgent(props: {
  agent: FeatureAgent | { id: string; messages: FeatureAgentMessage[] }
  before?: FeatureAgent
  state: FeatureState
  previous?: FeatureState
  sourceKey?: string
  extraMessages?: { agentId: string; messages: FeatureAgentMessage[] }
  result: FeatureAgentActivity
}): void {
  const { agent, before, result } = props
  const featureId = props.state.featureId
  const base = {
    version: 1 as const,
    featureId,
    source: 'feature-state',
    client: 'agent-center',
  }
  const identity = {
    agentId: agent.id,
    conversationId: agent.id,
    agentTypeId: FEATURE_AGENT_TYPE_ID,
    workspaceId: 'worktreeBranch' in agent ? agent.worktreeBranch : undefined,
  }
  const startedAt = 'startedAt' in agent ? agent.startedAt : undefined
  const started = Boolean(startedAt && before?.startedAt !== startedAt)
  if (startedAt && started)
    result.events.push({
      ...base,
      ...identity,
      sourceId: activityKey({ parts: [featureId, agent.id, 'started'] }),
      type: 'conversation_started',
      occurredAt: startedAt,
      reference: { kind: 'feature_agent', id: agent.id },
    })
  const previousMessages = new Set(
    [
      ...(before?.messages ??
        (agent.id === 'agent-1' ? props.previous?.featureAgentMessages : undefined) ??
        []),
      ...(before?.searchMessages ?? []),
    ].map((message) => message.id),
  )
  const messages = agentMessages({ agent, extraMessages: props.extraMessages })
  const currentIds = new Set(messages.map((message) => message.id))
  const dropped = [...previousMessages].some((id) => !currentIds.has(id))
  const truncated =
    dropped ||
    (agent.messages?.length ?? 0) >= 200 ||
    ('searchMessages' in agent && (agent.searchMessages?.length ?? 0) >= 200)
  if (
    (props.sourceKey && !props.previous) ||
    dropped ||
    messages.some((message) => !previousMessages.has(message.id)) ||
    started
  )
    result.coverage.push({
      featureId,
      conversationId: agent.id,
      sourceKey: props.sourceKey,
      sourceStatus: truncated ? 'truncated' : 'available',
      reason: truncated ? 'source-limit' : undefined,
    })
  const seen = new Set<string>()
  messages.forEach((message, ordinal) => {
    if (
      previousMessages.has(message.id) ||
      seen.has(message.id) ||
      message.role === 'error'
    )
      return
    seen.add(message.id)
    if (message.providerItem) return
    const sourceId = activityKey({ parts: [featureId, agent.id, message.id] })
    const normalized = normalizeActivityMessage({
      featureId,
      conversationId: agent.id,
      source: base.source,
      sourceId,
      messageId: message.id,
      occurredAt: message.createdAt,
      ordinal,
      role: message.role,
      text: message.text,
    })
    if (normalized.message) result.messages.push(normalized.message)
    result.events.push({
      ...base,
      ...identity,
      sourceId,
      type: message.role === 'agent' ? 'agent_response' : 'user_message',
      occurredAt: message.createdAt,
      reference: { kind: 'feature_message', id: message.id },
    })
  })
}

/** Stored and search messages, with extra messages replacing stored ones of the same id. */
function agentMessages(props: {
  agent: FeatureAgent | { id: string; messages: FeatureAgentMessage[] }
  extraMessages?: { agentId: string; messages: FeatureAgentMessage[] }
}): FeatureAgentMessage[] {
  const { agent } = props
  const stored = [
    ...(agent.messages ?? []),
    ...('searchMessages' in agent ? (agent.searchMessages ?? []) : []),
  ]
  const extra =
    props.extraMessages?.agentId === agent.id ? props.extraMessages.messages : []
  const addedIds = new Set(extra.map((message) => message.id))
  return extra.length
    ? [...stored.filter((message) => !addedIds.has(message.id)), ...extra]
    : stored
}
