import { normalizeActivityMessage } from '../../../../../core/activity/conversationContext/conversationContext'
import { queueActivity } from '../../../../../core/activity/activityQueue/activityQueue'
import { activityKey } from '../../../../../core/activity/projectActivity/projectActivity'
import {
  activityEventSchema,
  type ActivityEventInput,
  type ActivityIdentity,
  type DevelopmentSession,
  type PreservedActivityMessage,
} from '../../../../../schemas/activity.schema'

export type RuntimeEvent = Pick<ActivityEventInput, 'type' | 'metadata' | 'reference'> & {
  key: string
  sourceId?: string
  text?: string
  messageId?: string
}

/**
 * Collects a session's activity events and conversation messages, queueing
 * them in batches of up to 128 or after 250 ms. Each event is recorded once.
 */
export function createActivityBuffer(props: {
  root: string
  id: string
  identity: ActivityIdentity
  session: () => DevelopmentSession
}) {
  let ordinal = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const pending = new Map<string, ActivityEventInput>()
  const messages = new Map<string, PreservedActivityMessage>()
  const flush = (): void => {
    clearTimeout(timer)
    timer = undefined
    if (!pending.size) return
    const events = [...pending.values()].map((event) => ({
      ...event,
      nativeSessionId: props.session().nativeSessionId,
    }))
    const preserved = [...messages.values()]
    pending.clear()
    messages.clear()
    queueActivity({
      root: props.root,
      projectBatch: () => ({
        events,
        messages: preserved,
        sessions: [props.session()],
        coverage:
          preserved.length && props.identity.conversationId
            ? [
                {
                  featureId: props.identity.featureId,
                  conversationId: props.identity.conversationId,
                  sourceStatus: 'unknown',
                  reason: 'runtime-only',
                },
              ]
            : undefined,
      }),
    })
  }
  const record = (event: RuntimeEvent): void => {
    const current = props.session()
    const { id: sessionId, startedAt: _, ...identity } = current
    const normalized = activityEventSchema.safeParse({
      ...identity,
      version: 1,
      source: 'agent-center-runtime',
      sourceId: event.sourceId ?? activityKey({ parts: [props.id, event.key] }),
      sessionId,
      type: event.type,
      occurredAt: new Date().toISOString(),
      metadata: event.metadata,
      reference: event.reference,
    })
    if (normalized.success && !pending.has(normalized.data.sourceId)) {
      pending.set(normalized.data.sourceId, normalized.data)
      if (
        event.text &&
        props.identity.conversationId &&
        (event.type === 'user_message' || event.type === 'agent_response')
      ) {
        const { message } = normalizeActivityMessage({
          featureId: props.identity.featureId,
          conversationId: props.identity.conversationId,
          source: normalized.data.source,
          sourceId: normalized.data.sourceId,
          messageId: event.messageId ?? normalized.data.sourceId,
          occurredAt: normalized.data.occurredAt,
          sessionId,
          ordinal: ordinal++,
          role: event.type === 'user_message' ? 'user' : 'agent',
          text: event.text,
        })
        if (message) messages.set(message.sourceId, message)
      }
      if (pending.size >= 128) flush()
      else timer ??= setTimeout(flush, 250).unref()
    }
  }
  return { record, flush, hasPending: () => pending.size > 0 }
}
