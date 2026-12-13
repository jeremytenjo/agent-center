import type {
  Handoff,
  HandoffRun,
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
 * A pending provider permission on the active run always counts, on its own,
 * even while a question for the same run is with the Manager.
 * It is not: queued work, running work, a report waiting for the Manager's
 * own review, or a question the Manager is handling (awaiting the Manager,
 * or answered and being delivered). A failure that a later dispatch resolved no longer counts,
 * because it reads the handoff's current state, not its history.
 */

export const initiativeAttentionStatuses: InitiativeStatus[] = [
  'awaiting_authorization',
  'awaiting_decision',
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

/**
 * A handoff's attention. `attentions` lists every independent action the
 * person can take on it, so counts never collapse two of them into one:
 * - a pending provider permission on the active run is always its own entry,
 *   whatever the clarification, the Manager or the report is doing, and is
 *   listed first because the runtime is blocked on it;
 * - at most one other: an intervention Agent Center raised, an escalated
 *   decision, a question that waits for the user in the implementation
 *   conversation, or a failed attempt.
 * The generic "waiting in its conversation" entry is left out when the
 * permission explains the wait, because both describe the same interaction.
 * `attention` is the first entry, for surfaces that show one.
 */
export function handoffAttention(props: {
  handoff: Pick<Handoff, 'status' | 'attentionReason'>
  initiativeStatus: InitiativeStatus
  /** The latest attempt's failure, to explain a failed handoff. */
  failure?: string | null
  /** The handoff's open clarification, if it has one. */
  clarificationStatus?: ClarificationStatus | null
  /** Whether the active run's runtime waits for the user on a provider permission. */
  permissionPending?: boolean
}): { attention: HandoffAttention | null; attentions: HandoffAttention[] } {
  const permission: HandoffAttention[] = props.permissionPending
    ? [
        {
          kind: 'permission',
          reason:
            'The implementation agent is waiting for your permission in its conversation. Only you can answer it.',
        },
      ]
    : []
  const { attention: other } = otherAttention(props)
  const attentions = [...permission, ...(other ? [other] : [])]
  return { attention: attentions[0] ?? null, attentions }
}

function otherAttention(props: {
  handoff: Pick<Handoff, 'status' | 'attentionReason'>
  initiativeStatus: InitiativeStatus
  failure?: string | null
  clarificationStatus?: ClarificationStatus | null
  permissionPending?: boolean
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
    !props.permissionPending &&
    !(
      clarificationStatus &&
      (autonomousClarificationStatuses as readonly string[]).includes(clarificationStatus)
    )
  )
    return {
      attention: {
        kind: 'clarification',
        reason: 'The implementation agent is waiting for an answer in its conversation.',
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

/** Whether a run's runtime currently waits for the user on a provider permission. */
export function isPermissionPending(props: {
  run: Pick<HandoffRun, 'status' | 'permissionRequestedAt'> | null | undefined
}): { pending: boolean } {
  const { run } = props
  return {
    pending: Boolean(
      run?.permissionRequestedAt && ['reserved', 'running'].includes(run.status),
    ),
  }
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

/** An active run of the handoff waits for the user on a provider permission. */
export const handoffPermissionSql = `EXISTS (SELECT 1 FROM handoff_runs AS hr WHERE hr.handoff_id = h.id AND hr.permission_requested_at IS NOT NULL AND hr.status IN ('reserved', 'running'))`

const awaitingUserClarificationSql = `EXISTS (SELECT 1 FROM handoff_clarifications AS hc WHERE hc.handoff_id = h.id AND hc.status = 'awaiting_user')`

/** Every attention entry except the permission, exactly as `otherAttention` derives it. */
export const handoffOtherAttentionSql = `(i.status NOT IN (${sqlList(closedInitiativeStatuses)}) AND h.status NOT IN (${sqlList(closedHandoffStatuses)}) AND (h.attention_reason IS NOT NULL OR ${awaitingUserClarificationSql} OR (h.status = 'clarification_required' AND NOT ${autonomousClarificationSql} AND NOT ${handoffPermissionSql}) OR h.status = 'failed'))`

/** Whether the handoff has any attention entry (the `attention` filter). */
export const handoffAttentionSql = `(${handoffPermissionSql} OR ${handoffOtherAttentionSql})`

/** How many independent attention entries the handoff has (0, 1 or 2), for counts. */
export const handoffAttentionCountSql = `((CASE WHEN ${handoffPermissionSql} THEN 1 ELSE 0 END) + (CASE WHEN ${handoffOtherAttentionSql} THEN 1 ELSE 0 END))`

export const initiativeAttentionSql = `(i.status IN (${sqlList(initiativeAttentionStatuses)}))`

export function handoffFilterSql(props: { filter: HandoffFilter }): { sql: string } {
  if (props.filter === 'all') return { sql: '1' }
  if (props.filter === 'attention') return { sql: handoffAttentionSql }
  return { sql: `(h.status IN (${sqlList(handoffFilterStatuses[props.filter])}))` }
}
