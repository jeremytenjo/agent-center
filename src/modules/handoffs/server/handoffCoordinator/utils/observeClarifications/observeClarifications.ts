import type { HandoffRun } from '../../../../../../schemas/handoff.schema'
import { markHandoffClarification } from '../../../../core/handoffDispatch/handoffDispatch'
import { openHandoffStore } from '../../../../core/handoffWork/handoffWork'
import { markRunPermission } from '../../../../core/handoffPermissions/handoffPermissions'
import { readOpenClarification } from '../../../../core/handoffClarifications/clarificationRecords'
import { settleClarification } from '../../../../core/handoffClarifications/handoffClarifications'
import { routeRuntimeQuestion } from '../../../../core/handoffClarifications/requestClarification/requestClarification'
import type { HandoffRuntimePort } from '../handoffRuntimePort'
import {
  type ClarificationRuntime,
  pendingQuestion,
} from '../clarificationDelivery/clarificationDelivery'

/**
 * A handoff turn is live. Route a new provider question to the Manager;
 * keep a permission request (or a question that cannot be routed) with the
 * user; notice when a routed question stopped waiting.
 */
export async function observeBusyRun(props: {
  steps: ClarificationRuntime
  run: HandoffRun
  state: Awaited<ReturnType<HandoffRuntimePort['inspect']>>
}): Promise<void> {
  const { root, runtime } = props.steps
  const { run, state } = props
  const { store } = await openHandoffStore({ root })
  const question = pendingQuestion(state.question)
  let { clarification: open } = readOpenClarification({ store, runId: run.id })
  if (
    open?.source === 'runtime_question' &&
    open.status !== 'answered' &&
    question?.id !== open.runtimeQuestionId
  ) {
    await settleClarification({
      root,
      clarificationId: open.id,
      outcome: 'expired',
      note: 'The question stopped waiting before the Manager answered (answered in the implementation conversation, timed out, or withdrawn).',
    })
    open = null
  }
  let routed = Boolean(open)
  // A live turn may still be writing, so its Manager cannot run beside it
  // in the same checkout: a provider question there stays with the user.
  const manager = store.database
    .prepare('SELECT manager_conversation_id FROM handoffs WHERE id = ?')
    .get(run.handoffId) as { manager_conversation_id: string } | undefined
  const shared =
    Boolean(question && !open && manager) &&
    Boolean(
      await runtime.sharesWorkspace?.({
        conversationId: run.destinationConversationId,
        otherConversationId: manager?.manager_conversation_id ?? '',
      }),
    )
  if (question && !open && !shared) {
    const result = await routeRuntimeQuestion({ root, runId: run.id, question })
    routed = Boolean(
      result.clarification &&
      ['awaiting_manager', 'awaiting_user', 'answered'].includes(
        result.clarification.status,
      ),
    )
  }
  // A permission request is privileged: it is the user's, whatever else is
  // open, and attention counts it on its own from the run.
  await markRunPermission({ root, runId: run.id, pending: Boolean(state.approval) })
  const userWaits = Boolean(state.approval) || (Boolean(question) && !routed)
  if (userWaits || !routed)
    await markHandoffClarification({ root, runId: run.id, waiting: userWaits })
}

/**
 * A handoff turn ended. A run whose agent asked through its tool stays open
 * and waits for the answer instead of being settled; a provider question
 * cannot outlive its turn, so it expires.
 */
export async function holdsSuspendedRun(props: {
  steps: ClarificationRuntime
  run: HandoffRun
}): Promise<boolean> {
  const { root } = props.steps
  // A provider permission cannot outlive the turn that asked for it.
  await markRunPermission({ root, runId: props.run.id, pending: false })
  const { store } = await openHandoffStore({ root })
  const { clarification } = readOpenClarification({ store, runId: props.run.id })
  if (!clarification) return false
  if (clarification.source === 'agent_tool') {
    // Asked before the run was marked started: the handoff still says implementing.
    await markHandoffClarification({
      root,
      runId: props.run.id,
      waiting: true,
      clarificationId: clarification.id,
    })
    return true
  }
  await settleClarification({
    root,
    clarificationId: clarification.id,
    outcome: 'expired',
    note: 'The implementation turn ended before the answer arrived.',
  })
  return false
}
