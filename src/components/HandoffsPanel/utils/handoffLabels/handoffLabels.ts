import type {
  HandoffActor,
  HandoffEvent,
  HandoffRunStatus,
  HandoffStatus,
  InitiativeStatus,
} from '../../../../schemas/handoff.schema'
import type { HandoffConversationRef } from '../../../../schemas/handoffView.schema'
import type { Tone } from '../../../ui/Ui'

/** Readable labels for the domain states; the domain stays the only lifecycle model. */
export const handoffStatusLabels: Record<HandoffStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  ready: { label: 'Ready', tone: 'neutral' },
  queued: { label: 'Queued', tone: 'neutral' },
  implementing: { label: 'Implementing', tone: 'info' },
  clarification_required: { label: 'Clarification required', tone: 'warn' },
  awaiting_review: { label: 'Awaiting review', tone: 'review' },
  changes_requested: { label: 'Changes requested', tone: 'review' },
  accepted: { label: 'Accepted', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
}

export const runStatusLabels: Record<HandoffRunStatus, { label: string; tone: Tone }> = {
  reserved: { label: 'Reserved', tone: 'neutral' },
  running: { label: 'Running', tone: 'info' },
  completed: { label: 'Completed', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
  interrupted: { label: 'Interrupted', tone: 'warn' },
  cancelled: { label: 'Released', tone: 'neutral' },
}

export const initiativeStatusLabels: Record<
  InitiativeStatus,
  { label: string; tone: Tone }
> = {
  draft: { label: 'Draft', tone: 'neutral' },
  awaiting_authorization: { label: 'Awaiting authorization', tone: 'warn' },
  authorized: { label: 'Authorized', tone: 'info' },
  active: { label: 'Active', tone: 'info' },
  awaiting_decision: { label: 'Awaiting decision', tone: 'warn' },
  paused: { label: 'Paused', tone: 'neutral' },
  completed: { label: 'Completed', tone: 'good' },
  failed: { label: 'Failed', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
}

const text = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/**
 * A readable line for one lifecycle event, or null for internal coordinator
 * bookkeeping that the timeline leaves out (delivery records and successes).
 */
export function describeHandoffEvent(props: { event: HandoffEvent }): {
  text: string | null
} {
  const { event } = props
  const revision = event.revision ? ` (revision ${event.revision})` : ''
  const reason = text(event.details.reason) ?? text(event.details.failure)
  const lines: Record<string, string | null> = {
    handoff_created: 'Handoff created',
    revision_created: `Revision ${event.revision ?? ''} prepared${reason ? `: ${reason}` : ''}`,
    destination_assigned: 'Implementation agent assigned',
    destination_replaced: 'Implementation agent replaced',
    dispatch_requested: `Implementation queued${revision}`,
    dispatch_waiting: `Waiting to start${reason ? `: ${reason}` : ''}`,
    dispatch_released: `Reservation released${reason ? `: ${reason}` : ''}`,
    implementation_started: `Execution started${revision}`,
    implementation_report_submitted: 'Implementation report submitted',
    implementation_completed: 'Execution completed',
    implementation_failed: `Execution failed${reason ? `: ${reason}` : ''}`,
    execution_interrupted: `Execution interrupted${reason ? `: ${reason}` : ''}`,
    review_requested: 'Report delivered to the Manager for review',
    changes_requested: `Manager requested changes${revision}`,
    implementation_accepted: `Implementation accepted${revision}`,
    handoff_cancelled: 'Handoff cancelled',
    delivery_failed: `A delivery failed${reason ? `: ${reason}` : ''}`,
    report_requested: 'Agent Center asked for the missing report',
    clarification_requested: 'Waiting for an answer in the implementation conversation',
    clarification_resolved: 'The question was answered; implementation continues',
    attention_required: `Needs attention${reason ? `: ${reason}` : ''}`,
    attention_cleared: 'Attention cleared',
    execution_limit_reached: `Execution limit reached (${text(event.details.limit) ?? 'limit'})`,
  }
  return { text: lines[event.type] ?? null }
}

/** Who acted: the person, a conversation, or Agent Center itself. */
export function describeActor(props: {
  actor: HandoffActor
  conversations: Record<string, HandoffConversationRef>
}): { label: string; kind: 'user' | 'agent' | 'system' } {
  const { actor } = props
  if (actor.kind === 'human')
    return { label: actor.trusted ? `${actor.name} (desktop)` : actor.name, kind: 'user' }
  if (actor.kind === 'conversation')
    return {
      label: props.conversations[actor.conversationId]?.title ?? 'An agent conversation',
      kind: 'agent',
    }
  return { label: 'Agent Center', kind: 'system' }
}

export function formatTime(props: { value: string | null | undefined }): {
  text: string
} {
  if (!props.value) return { text: '' }
  const date = new Date(props.value)
  if (Number.isNaN(date.getTime())) return { text: '' }
  const sameDay = date.toDateString() === new Date().toDateString()
  return {
    text: sameDay
      ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      : date.toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }),
  }
}

export function formatDuration(props: { ms: number }): { text: string } {
  const seconds = Math.max(0, Math.floor(props.ms / 1000))
  if (seconds < 60) return { text: `${seconds}s` }
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return { text: `${minutes}m ${seconds % 60}s` }
  return { text: `${Math.floor(minutes / 60)}h ${minutes % 60}m` }
}
