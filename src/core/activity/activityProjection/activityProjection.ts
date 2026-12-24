import {
  activityEventSchema,
  developmentSessionSchema,
  type ActivityEventInput,
  type ActivityCoverage,
  type PreservedActivityMessage,
  type DevelopmentSession,
} from '../../../schemas/activity.schema'
import { type AgentConversation } from '../../../schemas/agentType.schema'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureAgentMessage, FeatureState } from '../../../schemas/state.schema'
import { normalizeActivityMessage } from '../conversationContext/conversationContext'
import { activityKey } from '../projectActivity/projectActivity'
import { approvalEvents } from './utils/approvalEvents/approvalEvents'
import { projectFeatureAgentActivity } from './utils/projectFeatureAgentActivity/projectFeatureAgentActivity'
import { projectFeatureLifecycleActivity } from './utils/projectFeatureLifecycleActivity/projectFeatureLifecycleActivity'

type Projection = {
  events: ActivityEventInput[]
  sessions?: DevelopmentSession[]
  messages?: PreservedActivityMessage[]
  coverage?: ActivityCoverage[]
}

export function projectConversationActivity(props: {
  conversation: AgentConversation
  previous?: AgentConversation
  sourceKey?: string
  observedStart?: boolean
  sourceTruncated?: boolean
  preservedSourceIds?: ReadonlySet<string>
}): Projection {
  const identity = {
    conversationId: props.conversation.id,
    agentId: props.conversation.id,
    agentTypeId: props.conversation.typeId,
    workspaceId: props.conversation.workspaceBranch ?? props.conversation.workspaceId,
    client: 'agent-center',
  }
  const sessionId = activityKey({
    parts: [props.conversation.id, 'retained-conversation'],
  })
  const previousIds = new Set(props.previous?.messages.map((message) => message.id))
  const events: ActivityEventInput[] = []
  const messages: PreservedActivityMessage[] = []
  if (!props.previous)
    events.push({
      ...identity,
      version: 1,
      source: 'standalone-conversation',
      sourceId: props.conversation.id,
      type: 'conversation_started',
      occurredAt: props.conversation.createdAt,
      reference: { kind: 'conversation', id: props.conversation.id },
    })
  props.conversation.messages.forEach((message, ordinal) => {
    if (previousIds.has(message.id)) return
    const sourceId = conversationMessageKey({
      conversationId: props.conversation.id,
      messageId: message.id,
    })
    const common = {
      ...identity,
      sessionId,
      version: 1 as const,
      source: 'standalone-conversation',
      occurredAt: message.createdAt,
      reference: { kind: 'conversation_message' as const, id: message.id },
    }
    if (
      (message.role === 'agent' || message.role === 'user') &&
      !props.preservedSourceIds?.has(sourceId)
    ) {
      events.push({
        ...common,
        sourceId,
        type: message.role === 'agent' ? 'agent_response' : 'user_message',
      })
      const normalized = normalizeActivityMessage({
        conversationId: props.conversation.id,
        source: common.source,
        sourceId,
        messageId: message.id,
        role: message.role,
        occurredAt: message.createdAt,
        ordinal,
        text: message.text,
      })
      if (normalized.message) messages.push(normalized.message)
    }
    if (message.changes?.length)
      events.push({
        ...common,
        sourceId: `${sourceId}:changes`,
        type: 'file_changes',
        metadata: { count: message.changes.length },
      })
    message.changes?.forEach((change) => {
      if (
        change.path.length > 512 ||
        change.path.startsWith('/') ||
        change.path.split('/').includes('..')
      )
        return
      events.push({
        ...common,
        sourceId: activityKey({ parts: [sourceId, 'file', change.path] }),
        type: 'file_changes',
        reference: {
          kind: 'workspace_file_fingerprint',
          id: activityKey({ parts: [change.path] }),
        },
      })
    })
  })
  const truncated =
    props.sourceTruncated ??
    (!props.previous && props.conversation.messages.length >= 200)
  return {
    events,
    sessions: [{ ...identity, id: sessionId, startedAt: props.conversation.createdAt }],
    messages,
    coverage: [
      {
        conversationId: props.conversation.id,
        sourceKey:
          props.sourceKey ?? `.agent-center/conversations/${props.conversation.id}.json`,
        sourceStatus: truncated ? 'truncated' : 'available',
        reason: truncated ? 'source-limit' : undefined,
        observedStart: props.observedStart,
        title: props.conversation.title,
      },
    ],
  }
}

export function conversationMessageKey(props: {
  conversationId: string
  messageId: string
}): string {
  return activityKey({ parts: [props.conversationId, props.messageId] })
}

export function projectFeatureCreation(props: {
  feature: FeatureDefinition
}): Projection {
  const occurredAt = props.feature.metadata?.createdAt
  return {
    events: occurredAt
      ? [
          {
            version: 1,
            featureId: props.feature.id,
            source: 'feature-definition',
            sourceId: activityKey({ parts: [props.feature.id, occurredAt] }),
            occurredAt,
            type: 'feature_lifecycle_changed',
            metadata: { status: 'created' },
            reference: { kind: 'feature_definition', id: props.feature.id },
          },
        ]
      : [],
  }
}

export function projectFeatureActivity(props: {
  state: FeatureState
  previous?: FeatureState
  sourceKey?: string
  extraMessages?: { agentId: string; messages: FeatureAgentMessage[] }
}): Projection {
  const agentActivity = projectFeatureAgentActivity({
    state: props.state,
    previous: props.previous,
    sourceKey: props.sourceKey,
    extraMessages: props.extraMessages,
  })
  const lifecycle = projectFeatureLifecycleActivity({
    state: props.state,
    previous: props.previous,
  })
  const previousApprovals = new Set(
    props.previous
      ? approvalEvents({ state: props.previous }).events.map((event) => event.sourceId)
      : [],
  )
  const events = [
    ...agentActivity.events,
    ...lifecycle.events,
    ...approvalEvents({ state: props.state }).events.filter(
      (event) => !previousApprovals.has(event.sourceId),
    ),
  ]
  return {
    events,
    sessions: lifecycle.sessions,
    messages: agentActivity.messages,
    coverage: agentActivity.coverage,
  }
}

// Old state schemas permit free-form dates. Skip malformed records individually.
export function validateProjectedActivity(props: Projection): Projection {
  const invalidSessions = new Set(
    props.sessions
      ?.filter((session) => !developmentSessionSchema.safeParse(session).success)
      .map((session) => session.id),
  )
  return {
    events: props.events.filter(
      (event) =>
        (!event.sessionId || !invalidSessions.has(event.sessionId)) &&
        activityEventSchema.safeParse(event).success,
    ),
    sessions: props.sessions?.filter((session) => !invalidSessions.has(session.id)),
    messages: props.messages,
    coverage: props.coverage,
  }
}

export function associateActivitySession(
  props: Projection & { session?: DevelopmentSession },
): Projection {
  const session = props.session
  if (
    !session ||
    !props.events.length ||
    !developmentSessionSchema.safeParse(session).success
  )
    return {
      events: props.events,
      sessions: props.sessions,
      messages: props.messages,
      coverage: props.coverage,
    }
  return {
    sessions: [...(props.sessions ?? []), session],
    messages: props.messages?.map((message) =>
      message.conversationId === session.conversationId
        ? { ...message, sessionId: session.id }
        : message,
    ),
    coverage: props.coverage,
    events: props.events.map((event) =>
      event.agentId !== session.agentId
        ? event
        : {
            ...event,
            sessionId: session.id,
            provider: session.provider,
            model: session.model,
            harness: session.harness,
            nativeSessionId: session.nativeSessionId,
            runId: session.runId,
            taskId: session.taskId,
            planVersion: session.planVersion,
          },
    ),
  }
}
