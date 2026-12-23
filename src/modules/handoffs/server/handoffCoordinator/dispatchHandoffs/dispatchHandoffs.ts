import type { CoordinatorContext } from '../utils/coordinatorContext'
import {
  type QueuedHandoff,
  openHandoffStore,
  readRunContext,
  readInstructionDelivery,
  listRuns,
  initiativeExecutable,
  markDeliverySubmission,
} from '../../../core/handoffWork/handoffWork'
import {
  requireManagerConversation,
  requireDestinationConversation,
} from '../../../core/handoffConversations/handoffConversations'
import { readProjectConfig } from '../../../../../core/repositories/projectConfig/projectConfig'
import { planHandoffAssignment } from '../../../core/handoffAssignment/handoffAssignment'
import { noteHandoffWaiting } from '../../../core/handoffWaiting/handoffWaiting'
import { flagHandoffAttention } from '../../../core/handoffDispatch/handoffDispatch'
import { createAgentConversation } from '../../../../../core/agents/agentConversations/agentConversations'
import { assignHandoffDestination } from '../../../core/handoffs/handoffs'
import {
  reserveHandoffRun,
  releaseHandoffRun,
  startHandoffRun,
} from '../../../core/handoffRuns/handoffRuns'
import { isAgentCenterError } from '../../../../../core/errors/AgentCenterError'
import type { HandoffRun } from '../../../../../schemas/handoff.schema'
import {
  recordHandoffDelivery,
  recordHandoffDeliveryOutcome,
} from '../../../core/handoffDeliveries/handoffDeliveries'
import { readHeadCommitSha } from '../utils/runCorrelation'
import { findDeliveredMessage } from '../utils/threadEvidence'
import { buildInstructionMessage } from '../../../core/handoffMessages/handoffMessages'
import {
  readConversation,
  messageOf,
  MAX_DELIVERY_ATTEMPTS,
} from '../utils/coordinatorHelpers'

/** Step 4: assign and reserve one queued handoff. */
export async function assignAndReserve(
  coordinator: CoordinatorContext,
  queued: QueuedHandoff,
): Promise<void> {
  const { root, runtime } = coordinator
  const { handoff } = queued
  try {
    await requireManagerConversation({
      root,
      conversationId: handoff.managerConversationId,
    })
  } catch {
    return
  }
  const { store } = await openHandoffStore({ root })
  const { config } = await readProjectConfig({ root })
  const { plan } = await planHandoffAssignment({
    root,
    store,
    handoff,
    newConversationUsesWorktree: config.workspaces?.agentWorktrees ?? false,
    preferNewConversation: queued.newConversation,
  })
  const waiting = (reason: string) =>
    noteHandoffWaiting({ root, handoffId: handoff.id, reason })
  if (plan.kind === 'wait') {
    await waiting(plan.reason)
    return
  }
  if (plan.kind === 'blocked') {
    await flagHandoffAttention({ root, handoffId: handoff.id, reason: plan.reason })
    return
  }
  const candidateUsesWorktree =
    plan.kind === 'create'
      ? (config.workspaces?.agentWorktrees ?? false)
      : (await readConversation({ root, conversationId: plan.conversationId }))
          ?.agentWorktree !== false
  const workspaceCheck = await runtime.checkWorkspace?.({
    conversationId: plan.kind === 'reuse' ? plan.conversationId : undefined,
    usesWorktree: candidateUsesWorktree,
    excludeHandoffId: handoff.id,
  })
  if (workspaceCheck?.busy) {
    await waiting(
      workspaceCheck.reason ??
        'Another agent conversation is using the shared project checkout.',
    )
    return
  }
  if (plan.kind === 'create')
    await createAgentConversation({
      root,
      id: plan.conversationId,
      input: { typeId: 'task', title: plan.title },
      // Implementations follow the project's worktree setting, unlike Task
      // conversations a person starts, which always use the checkout.
      agentWorktree: candidateUsesWorktree,
    })
  if (plan.conversationId !== handoff.destinationConversationId)
    await assignHandoffDestination({
      root,
      handoffId: handoff.id,
      actor: { kind: 'system', reason: 'automatic assignment' },
      input: {
        conversationId: plan.conversationId,
        expectedConversationId: handoff.destinationConversationId,
        reason: [`Automatic: ${plan.reason}.`, ...plan.skipped].join(' ').slice(0, 2_000),
      },
    })
  await runtime.withConversationLock(plan.conversationId, async () => {
    const state = await runtime.inspect(plan.conversationId)
    // A conversation that is responding to someone else keeps its turn; the handoff waits.
    if (state.busy || state.ownershipUncertain) {
      await waiting(
        state.busy
          ? 'The implementation conversation is busy with another turn.'
          : 'Agent Center cannot yet confirm which process owns the implementation conversation.',
      )
      return
    }
    try {
      await reserveHandoffRun({ root, handoffId: handoff.id })
    } catch (error) {
      if (isAgentCenterError(error) && error.details?.wait === true) {
        await waiting(messageOf(error))
        return
      }
      await flagHandoffAttention({
        root,
        handoffId: handoff.id,
        reason: messageOf(error),
      })
    }
  })
}

/** Step 5: deliver a reserved run's instructions as a turn in its conversation. */
export async function deliverInstructions(
  coordinator: CoordinatorContext,
  run: HandoffRun,
): Promise<void> {
  const { root, runtime, stopRequested } = coordinator
  const { context } = await readRunContext({ root, runId: run.id })
  const { store } = await openHandoffStore({ root })
  const delivery =
    readInstructionDelivery({ store, runId: run.id }).delivery ??
    (
      await recordHandoffDelivery({
        root,
        input: {
          handoffId: run.handoffId,
          purpose:
            run.revision > 1 ? 'revision_instructions' : 'implementation_instructions',
          idempotencyKey: `instructions:${run.id}`,
          revision: run.revision,
          runId: run.id,
        },
      })
    ).delivery
  const conversationId = run.destinationConversationId
  await runtime.withConversationLock(conversationId, async () => {
    const current = listRuns({ store, status: 'reserved' }).runs.find(
      (item) => item.id === run.id,
    )
    if (!current) return
    const release = (reason: string, requeue: boolean) =>
      releaseHandoffRun({ root, runId: run.id, reason, requeue })
    try {
      await requireManagerConversation({
        root,
        conversationId: context.handoff.managerConversationId,
      })
      await requireDestinationConversation({
        root,
        conversationId,
        managerConversationId: context.handoff.managerConversationId,
      })
    } catch (error) {
      await release(messageOf(error), true)
      return
    }
    if (!initiativeExecutable({ store, initiativeId: run.initiativeId }).executable) {
      await release('The initiative cannot start new work right now.', true)
      return
    }
    const state = await runtime.inspect(conversationId)
    if (state.busy || state.ownershipUncertain) return
    const destConversation = await readConversation({ root, conversationId })
    const workspaceCheck = await runtime.checkWorkspace?.({
      conversationId,
      usesWorktree: destConversation?.agentWorktree !== false,
      excludeHandoffId: run.handoffId,
    })
    if (workspaceCheck?.busy) {
      await noteHandoffWaiting({
        root,
        handoffId: run.handoffId,
        reason:
          workspaceCheck.reason ??
          'Another agent conversation is using the shared project checkout.',
      })
      return
    }
    if (state.runtimeError) {
      await release(state.runtimeError, true)
      await flagHandoffAttention({
        root,
        handoffId: run.handoffId,
        reason: `The implementation conversation cannot run: ${state.runtimeError}`,
      })
      return
    }
    const { sha: baseCommitSha } = await readHeadCommitSha({
      root,
      conversation: destConversation,
    })
    const started = async (messageId: string) => {
      const conversation = await readConversation({ root, conversationId })
      await startHandoffRun({
        root,
        runId: run.id,
        references: {
          ...(conversation?.workspaceId ? { workspaceId: conversation.workspaceId } : {}),
          ...(conversation?.workspaceBranch
            ? { workspaceBranch: conversation.workspaceBranch }
            : {}),
          ...(conversation?.threadId || conversation?.dshSessionId
            ? { providerSessionId: conversation.threadId ?? conversation.dshSessionId }
            : {}),
          ...(baseCommitSha ? { baseCommitSha } : {}),
          instructionMessageId: messageId,
          ...(conversation?.modelId || state.model
            ? { modelId: state.model ?? conversation?.modelId }
            : {}),
          ...(state.runtime ? { runtimeKind: state.runtime } : {}),
        },
      })
      await recordHandoffDeliveryOutcome({
        root,
        deliveryId: delivery.id,
        outcome: { status: 'delivered', messageId },
      })
    }
    const delivered = async () => {
      const conversation = await readConversation({ root, conversationId })
      return conversation
        ? findDeliveredMessage({ conversation, deliveryId: delivery.id }).message
        : null
    }
    // A send was marked before a crash or an error: the thread says whether it got there.
    if (delivery.submittedAt) {
      const message = await delivered()
      if (message) {
        await started(message.id)
        return
      }
      await markDeliverySubmission({ root, deliveryId: delivery.id, submitted: false })
    }
    await markDeliverySubmission({ root, deliveryId: delivery.id, submitted: true })
    try {
      await runtime.send({
        conversationId,
        message: buildInstructionMessage({ context }).text,
        handoff: {
          kind: 'instructions',
          deliveryId: delivery.id,
          runId: run.id,
          handoffId: run.handoffId,
          initiativeId: run.initiativeId,
          revision: run.revision,
          handoffTitle: context.handoff.title,
          managerConversationId: context.handoff.managerConversationId,
        },
      })
    } catch (error) {
      const message = await delivered()
      if (message) {
        // The instructions reached the thread but the turn failed to start; settling records it.
        await started(message.id)
        return
      }
      await markDeliverySubmission({ root, deliveryId: delivery.id, submitted: false })
      const { delivery: failed } = await recordHandoffDeliveryOutcome({
        root,
        deliveryId: delivery.id,
        outcome: { status: 'failed', failure: messageOf(error).slice(0, 4_000) },
      })
      if (failed.attemptCount >= MAX_DELIVERY_ATTEMPTS) {
        await release('The instructions could not be delivered.', true)
        await flagHandoffAttention({
          root,
          handoffId: run.handoffId,
          runId: run.id,
          reason: `The instructions could not be delivered: ${messageOf(error)}`,
        })
      }
      return
    }
    const message = await delivered()
    try {
      await started(message?.id ?? delivery.id)
    } catch (error) {
      // Authorization changed in the instant the turn started: stop it rather than run unauthorized.
      stopRequested.set(run.id, messageOf(error))
      await runtime.stop(conversationId).catch(() => undefined)
      await release(`Stopped: ${messageOf(error)}`, false)
    }
  })
}
