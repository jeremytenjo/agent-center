import type { CoordinatorContext } from '../utils/coordinatorContext'
import type { HandoffRun } from '../../../../../schemas/handoff.schema'
import {
  openHandoffStore,
  readRunContext,
  initiativeExecutable,
} from '../../../core/handoffWork/handoffWork'
import { finishHandoffRun } from '../../../core/handoffRuns/handoffRuns'
import {
  flagHandoffAttention,
  markRunReportRequested,
} from '../../../core/handoffDispatch/handoffDispatch'
import { clearHandoffAttention } from '../../../core/handoffWaiting/handoffWaiting'
import { captureRunSnapshot, readHeadCommitSha } from '../utils/runCorrelation'
import { readRunTurn, NO_REPORT_FAILURE } from '../utils/threadEvidence'
import { buildReportRequestMessage } from '../../../core/handoffMessages/handoffMessages'
import { readConversation, UNCERTAIN_OWNERSHIP_REASON } from '../utils/coordinatorHelpers'

/** Step 1: interrupt runs that must not continue. In-flight work of a paused initiative finishes its turn. */
export async function enforceRunControls(
  coordinator: CoordinatorContext,
  run: HandoffRun,
): Promise<void> {
  const { root, runtime, stopRequested } = coordinator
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
  const limit = (JSON.parse(authorization.limits_json) as { maxDurationMinutes?: number })
    .maxDurationMinutes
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
export async function settleRun(
  coordinator: CoordinatorContext,
  run: HandoffRun,
): Promise<void> {
  const { root, runtime, stopRequested, clarifications } = coordinator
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
              stopReason ?? 'The implementation turn was interrupted before it finished.',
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
