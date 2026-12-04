import {
  activityEventSchema,
  developmentSessionSchema,
  type ActivityEventInput,
  type ActivityCoverage,
  type PreservedActivityMessage,
  type ActivityIdentity,
  type DevelopmentSession,
} from '../../../schemas/activity.schema'
import {
  AGENT_CENTER_AGENT_TYPE_ID,
  type AgentConversation,
} from '../../../schemas/agentType.schema'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureAgentMessage, FeatureState } from '../../../schemas/state.schema'
import { normalizeActivityMessage } from '../conversationContext/conversationContext'
import { activityKey } from '../projectActivity/projectActivity'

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

function featureMessageKey(props: {
  featureId: string
  agentId: string
  messageId: string
}): string {
  return activityKey({ parts: [props.featureId, props.agentId, props.messageId] })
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
  const featureId = props.state.featureId
  const events: ActivityEventInput[] = []
  const sessions: DevelopmentSession[] = []
  const preserved: PreservedActivityMessage[] = []
  const coverage: ActivityCoverage[] = []
  const base = {
    version: 1 as const,
    featureId,
    source: 'feature-state',
    client: 'agent-center',
  }
  const previousAgents = new Map(
    props.previous?.featureAgents?.map((agent) => [agent.id, agent]),
  )
  const agents =
    props.state.featureAgents ??
    (props.state.featureAgentMessages?.length
      ? [{ id: 'agent-1', messages: props.state.featureAgentMessages }]
      : [])
  agents.forEach((agent) => {
    const identity = {
      agentId: agent.id,
      conversationId: agent.id,
      agentTypeId: AGENT_CENTER_AGENT_TYPE_ID,
      workspaceId: 'worktreeBranch' in agent ? agent.worktreeBranch : undefined,
    }
    const before = previousAgents.get(agent.id)
    if ('startedAt' in agent && agent.startedAt && before?.startedAt !== agent.startedAt)
      events.push({
        ...base,
        ...identity,
        sourceId: activityKey({ parts: [featureId, agent.id, 'started'] }),
        type: 'conversation_started',
        occurredAt: agent.startedAt,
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
    const seen = new Set<string>()
    const stored = [
      ...(agent.messages ?? []),
      ...('searchMessages' in agent ? (agent.searchMessages ?? []) : []),
    ]
    const extra =
      props.extraMessages?.agentId === agent.id ? props.extraMessages.messages : []
    const addedIds = new Set(extra.map((message) => message.id))
    const messages = extra.length
      ? [...stored.filter((message) => !addedIds.has(message.id)), ...extra]
      : stored
    const currentIds = new Set(messages.map((message) => message.id))
    const truncated =
      [...previousMessages].some((id) => !currentIds.has(id)) ||
      (agent.messages?.length ?? 0) >= 200 ||
      ('searchMessages' in agent && (agent.searchMessages?.length ?? 0) >= 200)
    if (
      (props.sourceKey && !props.previous) ||
      [...previousMessages].some((id) => !currentIds.has(id)) ||
      messages.some((message) => !previousMessages.has(message.id)) ||
      ('startedAt' in agent && agent.startedAt && before?.startedAt !== agent.startedAt)
    )
      coverage.push({
        featureId,
        conversationId: agent.id,
        sourceKey: props.sourceKey,
        sourceStatus: truncated ? 'truncated' : 'available',
        reason: truncated ? 'source-limit' : undefined,
      })
    messages.forEach((message, ordinal) => {
      if (
        previousMessages.has(message.id) ||
        seen.has(message.id) ||
        message.role === 'error'
      )
        return
      seen.add(message.id)
      if (message.providerItem) return
      const sourceId = featureMessageKey({
        featureId,
        agentId: agent.id,
        messageId: message.id,
      })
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
      if (normalized.message) preserved.push(normalized.message)
      events.push({
        ...base,
        ...identity,
        sourceId,
        type: message.role === 'agent' ? 'agent_response' : 'user_message',
        occurredAt: message.createdAt,
        reference: { kind: 'feature_message', id: message.id },
      })
    })
  })
  const previousRuns = new Map(props.previous?.agentRuns?.map((run) => [run.id, run]))
  props.state.agentRuns?.forEach((run) => {
    const previous = previousRuns.get(run.id)
    if (previous && previous.status === run.status && previous.threadId === run.threadId)
      return
    if (!activityEventSchema.shape.occurredAt.safeParse(run.startedAt).success) return
    const identity: ActivityIdentity = {
      featureId,
      taskId: run.taskId,
      runId: run.id,
      planVersion: run.planVersion,
      agentId: run.agentId,
      conversationId: run.agentId,
      agentTypeId: AGENT_CENTER_AGENT_TYPE_ID,
      nativeSessionId: run.threadId,
      workspaceId: props.state.featureAgents?.find((agent) => agent.id === run.agentId)
        ?.worktreeBranch,
      client: 'agent-center',
    }
    const sessionId = activityKey({ parts: [featureId, run.id, 'run'] })
    sessions.push({ ...identity, id: sessionId, startedAt: run.startedAt })
    if (
      run.finishedAt &&
      (run.status === 'completed' ||
        run.status === 'interrupted' ||
        run.status === 'failed')
    ) {
      events.push({
        ...base,
        ...identity,
        sessionId,
        sourceId: activityKey({ parts: [featureId, run.id, run.status, run.finishedAt] }),
        type: `session_${run.status}`,
        occurredAt: run.finishedAt,
        reference: { kind: 'agent_run', id: run.id },
      })
    }
  })
  Object.entries(props.state.tasks).forEach(([taskId, task]) => {
    const previousLength = props.previous?.tasks[taskId]?.history.length ?? 0
    task.history.slice(previousLength).forEach((change, index) => {
      const id = activityKey({
        parts: [
          featureId,
          taskId,
          previousLength + index,
          change.at,
          change.from,
          change.to,
        ],
      })
      events.push({
        ...base,
        taskId,
        sourceId: id,
        type: 'task_lifecycle_changed',
        occurredAt: change.at,
        reference: { kind: 'task_history', id: String(previousLength + index) },
        metadata: { previousStatus: change.from, status: change.to },
      })
    })
  })
  const archiveLength = props.previous?.archive?.events.length ?? 0
  props.state.archive?.events.slice(archiveLength).forEach((change, index) => {
    events.push({
      ...base,
      sourceId: activityKey({
        parts: [featureId, archiveLength + index, change.at, change.action],
      }),
      type: 'feature_lifecycle_changed',
      occurredAt: change.at,
      reference: { kind: 'feature_history', id: String(archiveLength + index) },
      metadata: { status: change.action },
    })
  })
  const previousApprovals = new Set(
    props.previous
      ? approvalEvents({ state: props.previous }).map((event) => event.sourceId)
      : [],
  )
  events.push(
    ...approvalEvents({ state: props.state }).filter(
      (event) => !previousApprovals.has(event.sourceId),
    ),
  )
  return { events, sessions, messages: preserved, coverage }
}

function approvalEvents(props: { state: FeatureState }): ActivityEventInput[] {
  const featureId = props.state.featureId
  const approvals = [
    ...props.state.plan.approvals.map((approval) => ({
      kind: 'plan',
      scope: approval.planVersion,
      at: approval.approvedAt,
      planVersion: approval.planVersion,
    })),
    ...props.state.sectionApprovals.map((approval) => ({
      kind: 'section',
      scope: approval.section,
      at: approval.approvedAt,
      planVersion: approval.planVersion,
    })),
    ...props.state.rubrics.approvals.map((approval) => ({
      kind: 'rubric',
      scope: approval.rubricId,
      at: approval.approvedAt,
      planVersion: approval.planVersion,
    })),
    ...props.state.decisions.approvals.map((approval) => ({
      kind: 'decision',
      scope: approval.decisionId,
      at: approval.approvedAt,
      planVersion: undefined,
    })),
  ]
  const events = approvals.map((approval): ActivityEventInput => ({
    version: 1,
    source: 'feature-state',
    featureId,
    planVersion: approval.planVersion,
    sourceId: activityKey({
      parts: [
        featureId,
        approval.kind,
        approval.scope,
        approval.at,
        approval.planVersion ?? '',
      ],
    }),
    type: 'approval_resolved',
    occurredAt: approval.at,
    reference: { kind: 'feature_approval', id: approval.scope },
    metadata: { kind: approval.kind, status: 'approved' },
  }))
  props.state.decisions.drafts.forEach((draft) => {
    const common = {
      version: 1 as const,
      source: 'feature-state',
      featureId,
      planVersion: draft.basedOnPlanVersion,
      reference: { kind: 'feature_approval' as const, id: draft.id },
    }
    events.push({
      ...common,
      agentId: draft.author.agentId,
      sourceId: activityKey({
        parts: [featureId, draft.id, draft.createdAt, 'decision-request'],
      }),
      type: 'approval_requested',
      occurredAt: draft.createdAt,
      metadata: { kind: 'decision' },
    })
    if (draft.status === 'rejected' && draft.reviewedAt)
      events.push({
        ...common,
        sourceId: activityKey({
          parts: [featureId, draft.id, draft.reviewedAt, 'decision-rejected'],
        }),
        type: 'approval_resolved',
        occurredAt: draft.reviewedAt,
        metadata: { kind: 'decision', status: 'rejected' },
      })
  })
  return events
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
