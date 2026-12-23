import type { CoordinatorContext } from '../utils/coordinatorContext'
import type {
  HandoffRun,
  HandoffDelivery,
  ConversationHandoffMarker,
} from '../../../../../schemas/handoff.schema'
import {
  readRunContext,
  openHandoffStore,
  initiativeExecutable,
  markDeliverySubmission,
} from '../../../core/handoffWork/handoffWork'
import {
  recordHandoffDelivery,
  recordHandoffDeliveryOutcome,
} from '../../../core/handoffDeliveries/handoffDeliveries'
import { runEvidence, findDeliveredMessage } from '../utils/threadEvidence'
import { summarizeRunEvidence } from '../../handoffObservability/summarizeRunEvidence'
import { buildOutcomeMessage } from '../../../core/handoffMessages/handoffMessages'
import { appendAgentConversationMessages } from '../../../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import {
  readConversation,
  messageOf,
  MAX_DELIVERY_ATTEMPTS,
} from '../utils/coordinatorHelpers'

/** Step 3a: every finished, coordinator-dispatched run gets one outcome delivery to its Manager. */
export async function routeOutcome(
  coordinator: CoordinatorContext,
  run: HandoffRun,
): Promise<void> {
  const { root } = coordinator
  const { context } = await readRunContext({ root, runId: run.id })
  await recordHandoffDelivery({
    root,
    input: {
      handoffId: run.handoffId,
      purpose: context.report ? 'implementation_report' : 'failure_notification',
      idempotencyKey: `outcome:${run.id}`,
      revision: run.revision,
      runId: run.id,
    },
  })
}

/** Step 3b: return an outcome to the Manager that originated the handoff. */
export async function deliverToManager(
  coordinator: CoordinatorContext,
  delivery: HandoffDelivery,
): Promise<void> {
  const { root, runtime } = coordinator
  if (!delivery.runId) return
  const managerId = delivery.destinationConversationId
  const manager = await readConversation({ root, conversationId: managerId })
  if (!manager) {
    await recordHandoffDeliveryOutcome({
      root,
      deliveryId: delivery.id,
      outcome: {
        status: 'cancelled',
        failure:
          'The Manager conversation no longer exists; the report stays with the handoff.',
      },
    })
    return
  }
  await runtime.withConversationLock(managerId, async () => {
    const state = await runtime.inspect(managerId)
    // The Manager is answering something else: the report waits its turn.
    if (state.busy || state.ownershipUncertain) return
    const { context } = await readRunContext({ root, runId: delivery.runId! })
    const implementation = await readConversation({
      root,
      conversationId: context.run.destinationConversationId,
    })
    const { store } = await openHandoffStore({ root })
    const { executable, initiative } = initiativeExecutable({
      store,
      initiativeId: context.run.initiativeId,
    })
    const continuation = executable && !manager.archivedAt && !state.runtimeError
    const evidence = runEvidence({
      conversation: implementation,
      run: context.run,
      hasReport: Boolean(context.report),
    }).evidence
    const { lines: evidenceLines } = await summarizeRunEvidence({
      root,
      handoffId: context.handoff.id,
      runId: context.run.id,
    }).catch(() => ({ lines: [] as string[] }))
    const text = buildOutcomeMessage({
      context,
      evidence,
      evidenceLines,
      implementationTitle: implementation?.title ?? 'a deleted conversation',
    }).text
    const marker: ConversationHandoffMarker = {
      kind: context.report ? 'report' : 'failure',
      deliveryId: delivery.id,
      runId: context.run.id,
      handoffId: context.handoff.id,
      initiativeId: context.initiative.id,
      revision: context.run.revision,
      handoffTitle: context.handoff.title,
      implementationConversationId: context.run.destinationConversationId,
      outcome: context.report?.outcome ?? context.run.status,
    }
    const done = (messageId: string) =>
      recordHandoffDeliveryOutcome({
        root,
        deliveryId: delivery.id,
        outcome: { status: 'delivered', messageId },
      })
    if (delivery.submittedAt) {
      const found = findDeliveredMessage({
        conversation: manager,
        deliveryId: delivery.id,
      }).message
      if (found) {
        await done(found.id)
        return
      }
      await markDeliverySubmission({ root, deliveryId: delivery.id, submitted: false })
    }
    const keep = async (why: string) => {
      const updated = await appendAgentConversationMessages({
        root,
        id: managerId,
        messages: [{ role: 'agent', text: `${text}\n\n${why}`, handoff: marker }],
      })
      await done(updated.messages.at(-1)?.id ?? delivery.id)
    }
    if (!continuation) {
      await keep(
        manager.archivedAt
          ? 'Kept without starting a Manager turn: this Manager conversation is archived.'
          : state.runtimeError
            ? `Kept without starting a Manager turn: ${state.runtimeError}`
            : `Kept without starting a Manager turn: the initiative is ${initiative.status.replaceAll('_', ' ')}.`,
      )
      return
    }
    await markDeliverySubmission({ root, deliveryId: delivery.id, submitted: true })
    try {
      await runtime.send({ conversationId: managerId, message: text, handoff: marker })
    } catch (error) {
      const refreshed = await readConversation({ root, conversationId: managerId })
      const found = refreshed
        ? findDeliveredMessage({ conversation: refreshed, deliveryId: delivery.id })
            .message
        : null
      if (found) {
        await done(found.id)
        return
      }
      await markDeliverySubmission({ root, deliveryId: delivery.id, submitted: false })
      const { delivery: failed } = await recordHandoffDeliveryOutcome({
        root,
        deliveryId: delivery.id,
        outcome: { status: 'failed', failure: messageOf(error).slice(0, 4_000) },
      })
      if (failed.attemptCount >= MAX_DELIVERY_ATTEMPTS)
        await keep(`Kept without starting a Manager turn: ${messageOf(error)}`)
      return
    }
    const refreshed = await readConversation({ root, conversationId: managerId })
    await done(
      (refreshed &&
        findDeliveredMessage({ conversation: refreshed, deliveryId: delivery.id }).message
          ?.id) ??
        delivery.id,
    )
  })
}
