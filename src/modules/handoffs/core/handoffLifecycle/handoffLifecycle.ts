import type {
  HandoffRunStatus,
  HandoffStatus,
  InitiativeStatus,
} from '../../../../schemas/handoff.schema'
import { invalidTransition } from '../utils/handoffStore'

/**
 * The only lifecycle moves an initiative can make. Authorization is tracked
 * separately: pausing keeps it, revoking or changing the scope ends it.
 */
export const initiativeTransitions: Record<InitiativeStatus, InitiativeStatus[]> = {
  draft: ['awaiting_authorization', 'cancelled'],
  awaiting_authorization: ['authorized', 'cancelled'],
  authorized: [
    'active',
    'awaiting_decision',
    'paused',
    'awaiting_authorization',
    'completed',
    'failed',
    'cancelled',
  ],
  active: [
    'awaiting_decision',
    'paused',
    'awaiting_authorization',
    'completed',
    'failed',
    'cancelled',
  ],
  awaiting_decision: [
    'authorized',
    'active',
    'paused',
    'awaiting_authorization',
    'failed',
    'cancelled',
  ],
  paused: ['authorized', 'active', 'awaiting_authorization', 'failed', 'cancelled'],
  completed: [],
  failed: [],
  cancelled: [],
}

/** States in which an initiative's authorization can let new work start. */
export const executableInitiativeStatuses: InitiativeStatus[] = ['authorized', 'active']

export const closedInitiativeStatuses: InitiativeStatus[] = [
  'completed',
  'failed',
  'cancelled',
]

/**
 * The only lifecycle moves a handoff can make. There is no per-handoff
 * approval: a handoff is executable through its initiative's authorization.
 */
export const handoffTransitions: Record<HandoffStatus, HandoffStatus[]> = {
  // Automatic assignment lets a handoff with instructions be dispatched before it has a destination.
  draft: ['ready', 'queued', 'cancelled'],
  ready: ['queued', 'cancelled'],
  queued: ['implementing', 'ready', 'cancelled'],
  implementing: ['clarification_required', 'awaiting_review', 'failed', 'cancelled'],
  clarification_required: ['implementing', 'ready', 'cancelled'],
  awaiting_review: ['accepted', 'changes_requested', 'cancelled'],
  changes_requested: ['ready', 'queued', 'cancelled'],
  failed: ['queued', 'ready', 'cancelled'],
  accepted: [],
  cancelled: [],
}

export const closedHandoffStatuses: HandoffStatus[] = ['accepted', 'cancelled']

/** A new revision may replace the instructions only while nothing is running them. */
export const revisableHandoffStatuses: HandoffStatus[] = [
  'draft',
  'ready',
  'clarification_required',
  'changes_requested',
  'failed',
]

/** States from which the Manager may ask Agent Center to dispatch the handoff. */
export const dispatchableHandoffStatuses: HandoffStatus[] = [
  'draft',
  'ready',
  'failed',
  'changes_requested',
]

/** Runs that hold their implementation conversation. */
export const activeRunStatuses: HandoffRunStatus[] = ['reserved', 'running']

export function assertInitiativeTransition(props: {
  from: InitiativeStatus
  to: InitiativeStatus
}): void {
  if (!initiativeTransitions[props.from].includes(props.to))
    throw invalidTransition(
      `An initiative cannot move from ${props.from} to ${props.to}.`,
    )
}

export function assertHandoffTransition(props: {
  from: HandoffStatus
  to: HandoffStatus
}): void {
  if (!handoffTransitions[props.from].includes(props.to))
    throw invalidTransition(`A handoff cannot move from ${props.from} to ${props.to}.`)
}
