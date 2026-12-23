import {
  listDeliveries,
  listManagerConversationIds,
  listQueuedHandoffs,
  listRuns,
  listUnroutedRuns,
  managerBoundPurposes,
  openHandoffStore,
} from '../../core/handoffWork/handoffWork'

import { appendManagerNotices } from './utils/managerNotices'
import { createClarificationSteps } from './utils/clarificationSteps'

import type { HandoffRuntimePort } from './utils/handoffRuntimePort'
import type { CoordinatorContext } from './utils/coordinatorContext'
import { enforceRunControls, settleRun } from './settleRuns/settleRuns'
import {
  assignAndReserve,
  deliverInstructions,
} from './dispatchHandoffs/dispatchHandoffs'
import { routeOutcome, deliverToManager } from './routeOutcomes/routeOutcomes'

/**
 * The server-side handoff coordinator. It owns no state of its own: every
 * cycle reads the durable handoff records and conversation files and moves
 * each piece of work one safe step forward:
 * - stop runs whose authorization was revoked, whose handoff or initiative was
 *   cancelled, or that ran longer than the authorized duration;
 * - settle runs whose turn ended (report, one report request, or failure);
 *   a run whose agent asked its Manager a question waits for the answer;
 * - route open clarifications: questions and user decisions to the Manager,
 *   the Manager's answers back to the same run (see clarificationSteps);
 * - route finished runs' outcomes to their Manager, as a turn when the
 *   initiative may continue, or as a kept message when it may not;
 * - assign and reserve queued handoffs, then deliver their instructions;
 * - add compact lifecycle notices to idle Manager threads.
 * A send is marked before it starts, and recovery looks for the delivered
 * message before sending again, so a crash never repeats a turn blindly.
 */
export function createHandoffCoordinator(props: {
  root: string
  runtime: HandoffRuntimePort
  intervalMs?: number
  onError?: (error: unknown) => void
  /** Runs after every cycle; the runtime publishes the handoff change signal here. */
  onCycle?: () => Promise<unknown>
}) {
  const { root, runtime } = props
  const stopRequested = new Map<string, string>()
  const clarifications = createClarificationSteps({ root, runtime })
  const coordinator: CoordinatorContext = { root, runtime, stopRequested, clarifications }
  let running = false
  let again = false
  let closed = false

  const guard = async (action: () => Promise<unknown>): Promise<void> => {
    try {
      await action()
    } catch (error) {
      props.onError?.(error)
    }
  }

  const cycle = async (): Promise<void> => {
    const { store } = await openHandoffStore({ root })
    const running = listRuns({ store, status: 'running' }).runs
    for (const run of running) await guard(() => enforceRunControls(coordinator, run))
    for (const run of running) await guard(() => settleRun(coordinator, run))
    for (const run of listUnroutedRuns({ store }).runs)
      await guard(() => routeOutcome(coordinator, run))
    for (const delivery of listDeliveries({ store, purposes: managerBoundPurposes })
      .deliveries)
      await guard(() => deliverToManager(coordinator, delivery))
    await clarifications.advanceAll(guard)
    for (const queued of listQueuedHandoffs({ store }).handoffs)
      await guard(() => assignAndReserve(coordinator, queued))
    for (const run of listRuns({ store, status: 'reserved' }).runs)
      await guard(() => deliverInstructions(coordinator, run))
    for (const managerId of (await listManagerConversationIds({ root }))
      .managerConversationIds)
      await guard(() => appendManagerNotices({ root, runtime, managerId }))
  }

  /** Runs one cycle now, or right after the one in progress. */
  const kick = async (): Promise<void> => {
    if (closed) return
    if (running) {
      again = true
      return
    }
    running = true
    try {
      do {
        again = false
        await guard(cycle)
        if (props.onCycle) await guard(props.onCycle)
      } while (again && !closed)
    } finally {
      running = false
    }
  }

  const timer = setInterval(() => void kick(), props.intervalMs ?? 2_000)
  timer.unref()

  return {
    kick,
    close: () => {
      closed = true
      clearInterval(timer)
    },
  }
}

export type HandoffCoordinator = ReturnType<typeof createHandoffCoordinator>
