import { randomUUID } from 'node:crypto'

import { queueActivity } from '../../../core/activity/activityQueue/activityQueue'
import { activityKey } from '../../../core/activity/projectActivity/projectActivity'
import {
  activityEventSchema,
  type ActivityEventInput,
  type ActivityIdentity,
  type DevelopmentSession,
} from '../../../schemas/activity.schema'
import type { AgentModelConfig } from '../../../schemas/agentModel.schema'
import type { ProviderEvent } from '../../../schemas/providerEvent.schema'

type TerminalStatus = 'completed' | 'interrupted' | 'failed'
type RuntimeEvent = Pick<ActivityEventInput, 'type' | 'metadata' | 'reference'> & {
  key: string
  sourceId?: string
}

export function createRuntimeActivity(props: {
  root: string
  identity: ActivityIdentity
  model: Pick<AgentModelConfig, 'providerName' | 'model' | 'runtime'>
  nativeSessionId?: string
  runSession?: { id: string; startedAt: string }
}) {
  const id = props.runSession?.id ?? randomUUID()
  const startedAt = props.runSession?.startedAt ?? new Date().toISOString()
  let nativeSessionId = props.nativeSessionId
  let turnId: string | undefined
  let finished = false
  let resumed = false
  let hasProviderResponse = false
  let hasResponseDelta = false
  const pending = new Map<string, ActivityEventInput>()
  const session = (): DevelopmentSession => ({
    ...props.identity,
    id,
    startedAt,
    client: 'agent-center',
    provider: props.model.providerName,
    model: props.model.model,
    harness: props.model.runtime,
    nativeSessionId,
  })
  const flush = (): void => {
    if (!pending.size) return
    const events = [...pending.values()].map((event) => ({ ...event, nativeSessionId }))
    pending.clear()
    queueActivity({
      root: props.root,
      projectBatch: () => ({ events, sessions: [session()] }),
    })
  }
  const record = (event: RuntimeEvent): void => {
    const current = session()
    const { id: sessionId, startedAt: _, ...identity } = current
    const normalized = activityEventSchema.safeParse({
      ...identity,
      version: 1,
      source: 'agent-center-runtime',
      sourceId: event.sourceId ?? activityKey({ parts: [id, event.key] }),
      sessionId,
      type: event.type,
      occurredAt: new Date().toISOString(),
      metadata: event.metadata,
      reference: event.reference,
    })
    if (normalized.success && !pending.has(normalized.data.sourceId))
      pending.set(normalized.data.sourceId, normalized.data)
    if (pending.size >= 128) flush()
  }
  return {
    session,
    start: () =>
      queueActivity({
        root: props.root,
        projectBatch: () => ({ events: [], sessions: [session()] }),
      }),
    recordUserMessage: (args: { id: string }) => {
      record({ key: args.id, type: 'user_message' })
      flush()
    },
    setNativeSession: (args: { id: string; resumed: boolean }) => {
      if (nativeSessionId === args.id && (!args.resumed || resumed)) return
      nativeSessionId = args.id
      if (args.resumed && !resumed) {
        resumed = true
        record({ key: 'resumed', type: 'conversation_resumed' })
      }
      if (pending.size) flush()
      else
        queueActivity({
          root: props.root,
          projectBatch: () => ({ events: [], sessions: [session()] }),
        })
    },
    observe: (args: {
      normalized: ProviderEvent[]
      providerTurnId?: string
      providerItem?: { id?: unknown; type?: unknown }
      nativeFeatureTranscript?: boolean
      aggregateFileChanges?: boolean
    }) => {
      if (finished) return
      if (args.providerTurnId) turnId = args.providerTurnId
      args.normalized.forEach((item) => {
        if (args.nativeFeatureTranscript && item.kind === 'message' && item.text.trim())
          hasResponseDelta = true
        if (item.kind === 'approval') {
          record({
            key: `request:${item.id}`,
            type: 'approval_requested',
            reference: { kind: 'provider_request', id: item.id },
            metadata: { kind: item.approvalKind },
          })
          flush()
        }
        if (item.kind === 'activity') {
          const status = [
            'running',
            'inProgress',
            'completed',
            'failed',
            'declined',
            'interrupted',
          ].find((value) => value === item.status)
          if (
            item.type === 'fileChange' &&
            !args.aggregateFileChanges &&
            status === 'completed' &&
            item.changes?.length
          ) {
            record({
              key: `file:${item.id}`,
              type: 'file_changes',
              reference: { kind: 'provider_item', id: item.id },
              metadata: { count: item.changes.length },
            })
          } else if (item.type !== 'fileChange') {
            record({
              key: `tool:${item.id}:${status ?? ''}`,
              type: 'tool_activity',
              reference: { kind: 'provider_item', id: item.id },
              metadata: { kind: item.type, status },
            })
          }
        }
      })
      const item = args.providerItem
      if (
        args.nativeFeatureTranscript &&
        item?.type === 'agentMessage' &&
        typeof item.id === 'string' &&
        props.identity.featureId &&
        props.identity.agentId
      ) {
        hasProviderResponse = true
        record({
          key: `response:${item.id}`,
          type: 'agent_response',
          sourceId: activityKey({
            parts: [
              'agent-response',
              props.identity.featureId,
              props.identity.agentId,
              nativeSessionId ?? id,
              item.id,
            ],
          }),
          reference: { kind: 'provider_item', id: item.id },
        })
      }
    },
    resolveApproval: (args: { id: string; decision: string }) => {
      record({
        key: `resolution:${args.id}`,
        type: 'approval_resolved',
        reference: { kind: 'provider_request', id: args.id },
        metadata: { status: args.decision },
      })
      flush()
    },
    finish: (args: {
      status: TerminalStatus
      observedTurn?: boolean
      changes?: number
    }) => {
      if (finished) return
      finished = true
      if (args.changes)
        record({
          key: 'changes',
          type: 'file_changes',
          metadata: { count: args.changes },
        })
      if (args.status === 'completed' && hasResponseDelta && !hasProviderResponse) {
        record({
          key: 'reply',
          type: 'agent_response',
          reference: turnId ? { kind: 'provider_turn', id: turnId } : undefined,
        })
      }
      if (args.observedTurn && args.status === 'completed')
        record({
          key: 'turn',
          type: 'turn_completed',
          reference: turnId ? { kind: 'provider_turn', id: turnId } : undefined,
        })
      if (!props.runSession) record({ key: 'finished', type: `session_${args.status}` })
      flush()
    },
  }
}

export type RuntimeActivity = ReturnType<typeof createRuntimeActivity>
