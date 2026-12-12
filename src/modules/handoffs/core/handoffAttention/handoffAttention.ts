import type {
  Handoff,
  HandoffStatus,
  Initiative,
  InitiativeStatus,
} from '../../../../schemas/handoff.schema'
import {
  autonomousClarificationStatuses,
  type ClarificationStatus,
} from '../../../../schemas/handoffClarification.schema'
import type {
  HandoffAttention,
  HandoffFilter,
} from '../../../../schemas/handoffView.schema'
import {
  closedHandoffStatuses,
  closedInitiativeStatuses,
} from '../handoffLifecycle/handoffLifecycle'

/**
 * The one definition of handoff attention and filter membership. The overview
 * counts, the panel's filters, the tab counter, and the inline cards all use
 * it (the SQL forms below are built from the same lists), so they agree.
 *
 * Attention means the person may need to act:
 * - an initiative awaiting authorization or a decision (counted once for the
 *   initiative, never again for each of its handoffs);
 * - a handoff, in an initiative that is still open, that Agent Center
 *   stopped on (`attention_reason`: a reached limit, an unavailable Manager,
 *   uncertain ownership, an undeliverable answer), whose question the Manager
 *   escalated to the user (one decision, counted once), that waits for the
 *   user in its implementation conversation (a permission request, or a
 *   question not routed to the Manager), or whose latest attempt failed.
 * It is not: queued work, running work, a report waiting for the Manager's
 * own review, or a question the Manager is handling (awaiting the Manager,
 * or answered and being delivered). A failure that a later dispatch resolved no longer counts,
 * because it reads the handoff's current state, not its history.
 */

export const initiativeAttentionStatuses: InitiativeStatus[] = [
  'awaiting_authorization',
  'awaiting_decision',
]

/** Handoff states that need the person (on top of an explicit `attention_reason`). */
export const handoffAttentionStatuses: HandoffStatus[] = [
  'clarification_required',
  'failed',
]

export const handoffFilterStatuses: Record<
  Exclude<HandoffFilter, 'all' | 'attention'>,
  HandoffStatus[]
> = {
  active: [
    'implementing',
    'clarification_required',
    'awaiting_review',
    'changes_requested',
  ],
  queued: ['ready', 'queued'],
  completed: ['accepted', 'failed', 'cancelled'],
}

export function initiativeAttention(props: {
  initiative: Pick<Initiative, 'status'>
  /** The reason the Manager or a limit gave for a decision, when one was recorded. */
  decisionReason?: string | null
}): { attention: HandoffAttention | null } {
  if (props.initiative.status === 'awaiting_authorization')
    return {
      attention: {
        kind: 'authorization',
        reason: 'The Manager is waiting for you to authorize this initiative.',
      },
    }
  if (props.initiative.status === 'awaiting_decision')
    return {
      attention: {
        kind: 'decision',
        reason: props.decisionReason || 'The Manager is waiting for your decision.',
      },
    }
  return { attention: null }
}

export function handoffAttention(props: {
  handoff: Pick<Handoff, 'status' | 'attentionReason'>
  initiativeStatus: InitiativeStatus
  /** The latest attempt's failure, to explain a failed handoff. */
  failure?: string | null
  /** The handoff's open clarification, if it has one. */
  clarificationStatus?: ClarificationStatus | null
}): { attention: HandoffAttention | null } {
  const { handoff, clarificationStatus } = props
  if (
    closedInitiativeStatuses.includes(props.initiativeStatus) ||
    closedHandoffStatuses.includes(handoff.status)
  )
    return { attention: null }
  if (handoff.attentionReason)
    return { attention: { kind: 'intervention', reason: handoff.attentionReason } }
  if (clarificationStatus === 'awaiting_user')
    return {
      attention: {
        kind: 'decision',
        reason:
          'The Manager escalated an implementation question to you. Decide it in the Manager conversation.',
      },
    }
  if (
    handoff.status === 'clarification_required' &&
    !(
      clarificationStatus &&
      (autonomousClarificationStatuses as readonly string[]).includes(clarificationStatus)
    )
  )
    return {
      attention: {
        kind: 'clarification',
        reason:
          'The implementation agent is waiting for an answer or a permission in its conversation.',
      },
    }
  if (handoff.status === 'failed')
    return {
      attention: {
        kind: 'failure',
        reason: props.failure
          ? `The latest attempt failed: ${props.failure}`
          : 'The latest attempt failed.',
      },
    }
  return { attention: null }
}

/** Whether a handoff belongs to a filter; `attention` is the derived attention above. */
export function matchesHandoffFilter(props: {
  filter: HandoffFilter
  status: HandoffStatus
  attention: HandoffAttention | null
}): { matches: boolean } {
  if (props.filter === 'all') return { matches: true }
  if (props.filter === 'attention') return { matches: props.attention !== null }
  return { matches: handoffFilterStatuses[props.filter].includes(props.status) }
}

const sqlList = (values: string[]): string =>
  values.map((value) => `'${value}'`).join(', ')

/**
 * The same rules as SQL over `handoffs AS h` joined to `initiatives AS i`,
 * for counts that must cover every record, not one page.
 */
const autonomousClarificationSql = `EXISTS (SELECT 1 FROM handoff_clarifications AS hc WHERE hc.handoff_id = h.id AND hc.status IN (${sqlList([...autonomousClarificationStatuses])}))`

export const handoffAttentionSql = `(i.status NOT IN (${sqlList(closedInitiativeStatuses)}) AND h.status NOT IN (${sqlList(closedHandoffStatuses)}) AND (h.attention_reason IS NOT NULL OR (h.status IN (${sqlList(handoffAttentionStatuses)}) AND NOT (h.status = 'clarification_required' AND ${autonomousClarificationSql}))))`

export const initiativeAttentionSql = `(i.status IN (${sqlList(initiativeAttentionStatuses)}))`

export function handoffFilterSql(props: { filter: HandoffFilter }): { sql: string } {
  if (props.filter === 'all') return { sql: '1' }
  if (props.filter === 'attention') return { sql: handoffAttentionSql }
  return { sql: `(h.status IN (${sqlList(handoffFilterStatuses[props.filter])}))` }
}
