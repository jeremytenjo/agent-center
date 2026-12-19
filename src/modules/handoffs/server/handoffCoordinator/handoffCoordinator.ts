import {
  appendAgentConversationMessages,
  createAgentConversation,
  getAgentConversation,
} from '../../../../core/agents/agentConversations/agentConversations'
import { isAgentCenterError } from '../../../../core/errors/AgentCenterError'
import { readProjectConfig } from '../../../../core/repositories/projectConfig/projectConfig'
import type { AgentConversation } from '../../../../schemas/agentType.schema'
import type {
  ConversationHandoffMarker,
  HandoffDelivery,
  HandoffRun,
} from '../../../../schemas/handoff.schema'
import {
  assignHandoffDestination,
  buildInstructionMessage,
  buildOutcomeMessage,
  buildReportRequestMessage,
  clearHandoffAttention,
  finishHandoffRun,
  flagHandoffAttention,
  initiativeExecutable,
  listDeliveries,
  listManagerConversationIds,
  listQueuedHandoffs,
  listRuns,
  listUnroutedRuns,
  managerBoundPurposes,
  markDeliverySubmission,
  markRunReportRequested,
  noteHandoffWaiting,
  openHandoffStore,
  planHandoffAssignment,
  readInstructionDelivery,
  readRunContext,
  recordHandoffDelivery,
  recordHandoffDeliveryOutcome,
  releaseHandoffRun,
  requireDestinationConversation,
  requireManagerConversation,
  reserveHandoffRun,
  startHandoffRun,
  type QueuedHandoff,
} from '../../core'
import {
  findDeliveredMessage,
  NO_REPORT_FAILURE,
  readRunTurn,
  runEvidence,
} from './utils/threadEvidence'
import { captureRunSnapshot, readHeadCommitSha } from './utils/runCorrelation'
import { appendManagerNotices } from './utils/managerNotices'
import { createClarificationSteps } from './utils/clarificationSteps'
import { summarizeRunEvidence } from '../handoffObservability/summarizeRunEvidence'

/**
 * What the coordinator needs from the runtime that owns conversations. The
 * runtime supervisor provides it, so handoff turns run through the same
 * runner, locks, journal, and recovery as every other conversation turn.
 */
export type HandoffRuntimePort = {
  /** Serializes with every other action on the conversation, including deletion. */
  withConversationLock: <T>(
    conversationId: string,
    action: () => Promise<T>,
  ) => Promise<T>
  inspect: (conversationId: string) => Promise<{
    busy: boolean
    ownershipUncertain: boolean
    runtimeError: string | null
    /** A provider question (never a permission) waiting for an answer, if any. */
    question: unknown
    /** A privileged permission request; only the user answers it. */
    approval?: unknown
    activities?: Record<string, unknown>[]
    model?: string
    runtime?: string | null
  }>
  /** Starts a turn with this message; the caller holds the conversation's lock. */
  send: (args: {
    conversationId: string
    message: string
    handoff: ConversationHandoffMarker
  }) => Promise<unknown>
  stop: (conversationId: string) => Promise<unknown>
  /** Checks whether the effective workspace for a conversation is busy with another active execution. */
  checkWorkspace?: (args: {
    conversationId?: string
    usesWorktree: boolean
    excludeHandoffId?: string
  }) => Promise<{ busy: boolean; reason?: string }>
  /**
   * Whether two conversations execute in the same effective workspace. When it
   * is absent the coordinator assumes they do not.
   */
  sharesWorkspace?: (args: {
    conversationId: string
    otherConversationId: string
  }) => Promise<boolean>
  /** Answers the exact pending provider question; throws when it no longer waits. */
  answerQuestion?: (args: {
    conversationId: string
    questionId: string
    answer: unknown
    handoff?: ConversationHandoffMarker
  }) => Promise<unknown>
}

const MAX_DELIVERY_ATTEMPTS = 3

/** Raised while another living process may own an implementation turn; cleared once it does not. */
export const UNCERTAIN_OWNERSHIP_REASON =
  'Agent Center cannot confirm which process owns the implementation turn. It will not settle or repeat the turn until ownership is clear; check the implementation conversation.'

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

async function readConversation(props: {
  root: string
  conversationId: string
}): Promise<AgentConversation | null> {
  try {
    return await getAgentConversation({ root: props.root, id: props.conversationId })
  } catch (error) {
    if (isAgentCenterError(error)) return null
    throw error
  }
}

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

  /** Step 1: interrupt runs that must not continue. In-flight work of a paused initiative finishes its turn. */
  const enforceRunControls = async (run: HandoffRun): Promise<void> => {
    const { store } = await openHandoffStore({ root })
    const authorization = store.database
      .prepare('SELECT status, limits_json FROM initiative_authorizations WHERE id = ?')
      .get(run.authorizationId) as { status: string; limits_json: string }
    const handoff = store.database
      .prepare('SELECT status FROM handoffs WHERE id = ?')
      .get(run.handoffId) as { status: string }
    const initiative = store.database
      .prepare('SELECT status FROM initiatives WHERE id = ?')
      .get(run.initiativeId) as { status: string }
    const limit = (
      JSON.parse(authorization.limits_json) as { maxDurationMinutes?: number }
    ).maxDurationMinutes
    const reason =
      authorization.status === 'revoked'
        ? 'The initiative authorization was revoked.'
        : handoff.status === 'cancelled'
          ? 'The handoff was cancelled.'
          : ['cancelled', 'failed', 'completed'].includes(initiative.status)
            ? `The initiative was ${initiative.status}.`
            : limit &&
                run.startedAt &&
                Date.now() - Date.parse(run.startedAt) > limit * 60_000
              ? `The run exceeded the authorized ${limit} minute limit.`
              : null
    if (!reason || stopRequested.has(run.id)) return
    stopRequested.set(run.id, reason)
    await runtime.stop(run.destinationConversationId).catch(() => undefined)
  }

  /** Step 2: settle a running run whose turn ended. */
  const settleRun = async (run: HandoffRun): Promise<void> => {
    const conversation = await readConversation({
      root,
      conversationId: run.destinationConversationId,
    })
    if (!conversation) {
      await finishHandoffRun({
        root,
        runId: run.id,
        outcome: {
          status: 'interrupted',
          failure: 'The implementation conversation no longer exists.',
        },
      })
      return
    }
    const state = await runtime.inspect(run.destinationConversationId)
    if (state.ownershipUncertain) {
      await flagHandoffAttention({
        root,
        handoffId: run.handoffId,
        runId: run.id,
        reason: UNCERTAIN_OWNERSHIP_REASON,
      })
      return
    }
    await clearHandoffAttention({
      root,
      handoffId: run.handoffId,
      reason: UNCERTAIN_OWNERSHIP_REASON,
    })
    if (state.busy) {
      await captureRunSnapshot({
        root,
        runId: run.id,
        conversationId: run.destinationConversationId,
        activities: state.activities,
        runtimeError: state.runtimeError,
      })
      await clarifications.observeBusyRun({ run, state })
      return
    }
    await captureRunSnapshot({
      root,
      runId: run.id,
      conversationId: run.destinationConversationId,
      activities: state.activities,
      runtimeError: state.runtimeError,
    })
    const { sha: headCommitSha } = await readHeadCommitSha({ root, conversation })
    const turn = readRunTurn({ conversation, runId: run.id })
    const { context } = await readRunContext({ root, runId: run.id })
    if (context.report) {
      await finishHandoffRun({
        root,
        runId: run.id,
        outcome: {
          status: 'completed',
          ...(turn.response ? { reportMessageId: turn.response.id } : {}),
          ...(headCommitSha ? { headCommitSha } : {}),
        },
      })
      return
    }
    const stopReason = stopRequested.get(run.id)
    // The agent asked its Manager and ended its turn: the run waits, it is not settled.
    if (!stopReason && (await clarifications.holdsSuspendedRun({ run }))) return
    const { store } = await openHandoffStore({ root })
    if (
      turn.outcome === 'completed' &&
      !stopReason &&
      !run.reportRequestedAt &&
      initiativeExecutable({ store, initiativeId: run.initiativeId }).executable
    ) {
      const asked = await runtime
        .withConversationLock(run.destinationConversationId, async () => {
          if ((await runtime.inspect(run.destinationConversationId)).busy) return 'busy'
          if (!(await markRunReportRequested({ root, runId: run.id })).requested)
            return 'done'
          await runtime.send({
            conversationId: run.destinationConversationId,
            message: buildReportRequestMessage({ context }).text,
            handoff: {
              kind: 'report_request',
              runId: run.id,
              handoffId: run.handoffId,
              initiativeId: run.initiativeId,
              revision: run.revision,
              handoffTitle: context.handoff.title,
              managerConversationId: context.handoff.managerConversationId,
            },
          })
          return 'sent'
        })
        .catch(() => 'failed' as const)
      if (asked === 'sent' || asked === 'busy') return
    }
    stopRequested.delete(run.id)
    await finishHandoffRun({
      root,
      runId: run.id,
      outcome:
        stopReason || turn.outcome === 'interrupted'
          ? {
              status: 'interrupted',
              ...(headCommitSha ? { headCommitSha } : {}),
              failure:
                stopReason ??
                'The implementation turn was interrupted before it finished.',
            }
          : turn.outcome === 'failed'
            ? {
                status: 'failed',
                ...(headCommitSha ? { headCommitSha } : {}),
                failure: (turn.response?.text ?? 'The implementation turn failed.').slice(
                  0,
                  4_000,
                ),
              }
            : {
                status: 'failed',
                ...(headCommitSha ? { headCommitSha } : {}),
                failure: NO_REPORT_FAILURE,
              },
    })
  }

  /** Step 4: assign and reserve one queued handoff. */
  const assignAndReserve = async (queued: QueuedHandoff): Promise<void> => {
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
          reason: [`Automatic: ${plan.reason}.`, ...plan.skipped]
            .join(' ')
            .slice(0, 2_000),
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
  const deliverInstructions = async (run: HandoffRun): Promise<void> => {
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
            ...(conversation?.workspaceId
              ? { workspaceId: conversation.workspaceId }
              : {}),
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

  /** Step 3a: every finished, coordinator-dispatched run gets one outcome delivery to its Manager. */
  const routeOutcome = async (run: HandoffRun): Promise<void> => {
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
  const deliverToManager = async (delivery: HandoffDelivery): Promise<void> => {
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
          findDeliveredMessage({ conversation: refreshed, deliveryId: delivery.id })
            .message?.id) ??
          delivery.id,
      )
    })
  }

  const cycle = async (): Promise<void> => {
    const { store } = await openHandoffStore({ root })
    const running = listRuns({ store, status: 'running' }).runs
    for (const run of running) await guard(() => enforceRunControls(run))
    for (const run of running) await guard(() => settleRun(run))
    for (const run of listUnroutedRuns({ store }).runs)
      await guard(() => routeOutcome(run))
    for (const delivery of listDeliveries({ store, purposes: managerBoundPurposes })
      .deliveries)
      await guard(() => deliverToManager(delivery))
    await clarifications.advanceAll(guard)
    for (const queued of listQueuedHandoffs({ store }).handoffs)
      await guard(() => assignAndReserve(queued))
    for (const run of listRuns({ store, status: 'reserved' }).runs)
      await guard(() => deliverInstructions(run))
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
