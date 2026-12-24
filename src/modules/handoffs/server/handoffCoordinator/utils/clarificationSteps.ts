import type { HandoffRuntimePort } from './handoffRuntimePort'
import { openHandoffStore } from '../../../core/handoffWork/handoffWork'
import { listOpenClarifications } from '../../../core/handoffClarifications/clarificationQueries'
import type { HandoffRun } from '../../../../../schemas/handoff.schema'
import {
  observeBusyRun,
  holdsSuspendedRun,
} from './observeClarifications/observeClarifications'
import { deliverToManager } from './deliverToManager/deliverToManager'
import { deliverAnswer } from './deliverAnswer/deliverAnswer'

/**
 * The coordinator's clarification steps. A question moves through durable
 * records only, so a restarted runtime continues where the last one stopped:
 * - a provider question in a live handoff turn becomes a clarification routed
 *   to the run's Manager; a permission request never does;
 * - a question (or the user's decision on an escalated one) reaches the
 *   Manager as a turn, once, when the Manager is idle, its workspace is free,
 *   and the initiative may continue;
 * - the Manager's answer reaches the exact waiting interaction: the pending
 *   provider question, or a continuation turn of the same run. It goes only
 *   after the Manager's turn ended and the implementation's workspace is
 *   free, and only while the initiative may continue.
 * Each send is marked before it starts, and recovery reads the thread for the
 * delivered message before sending again.
 */

export function createClarificationSteps(props: {
  root: string
  runtime: HandoffRuntimePort
}) {
  const steps = { root: props.root, runtime: props.runtime }

  /** Moves every open clarification one safe step. */
  const advanceAll = async (guard: (action: () => Promise<unknown>) => Promise<void>) => {
    const { store } = await openHandoffStore({ root: steps.root })
    for (const clarification of listOpenClarifications({ store }).clarifications) {
      if (clarification.status === 'awaiting_manager')
        await guard(() => deliverToManager({ steps, clarification }))
      else if (clarification.status === 'answered')
        await guard(() => deliverAnswer({ steps, clarification }))
    }
  }

  return {
    observeBusyRun: (args: {
      run: HandoffRun
      state: Parameters<typeof observeBusyRun>[0]['state']
    }) => observeBusyRun({ steps, ...args }),
    holdsSuspendedRun: (args: { run: HandoffRun }) =>
      holdsSuspendedRun({ steps, ...args }),
    advanceAll,
  }
}
