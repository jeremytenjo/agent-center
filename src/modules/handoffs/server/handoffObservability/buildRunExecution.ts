import { getAgentConversation } from '../../../../core/agents/agentConversations/agentConversations'
import { ERROR_CODES, AgentCenterError } from '../../../../core/errors/AgentCenterError'
import type { ConversationInspection } from '../../../../server/agents/conversationRunner/conversationRunnerTypes'
import type { HandoffRunExecution } from '../../../../schemas/handoffView.schema'
import { getHandoffView } from '../../core/handoffViews/handoffViews'
import { openHandoffStore } from '../../core/handoffWork/handoffWork'
import { readHandoffRunSnapshot } from '../../core/handoffRunSnapshots/handoffRunSnapshots'
import { attributeRunMessages } from './runAttribution'

function extractPlanFromActivities(
  activities: Record<string, unknown>[],
): { step: string; status: string }[] | null {
  for (let i = activities.length - 1; i >= 0; i -= 1) {
    const item = activities[i]
    if (item?.type === 'agentPlan' && Array.isArray(item.items)) {
      const steps = item.items
        .filter(
          (entry): entry is { step: string; status: string } =>
            Boolean(entry) &&
            typeof entry === 'object' &&
            typeof (entry as { step?: unknown }).step === 'string',
        )
        .map((entry) => ({
          step: entry.step,
          status: typeof entry.status === 'string' ? entry.status : 'pending',
        }))
      if (steps.length > 0) return steps
    }
  }
  return null
}

/**
 * Builds the execution-attempt-specific observability view for one handoff run.
 * Live runtime state is inspected ONLY when this exact run is currently running;
 * historical runs read from exact attributed conversation messages and the
 * run's bounded activity snapshot without starting any provider session.
 */
export async function buildRunExecution(props: {
  root: string
  handoffId: string
  runId: string
  inspectConversation: (conversationId: string) => Promise<ConversationInspection | null>
}): Promise<{ execution: HandoffRunExecution }> {
  const view = await getHandoffView({
    root: props.root,
    handoffId: props.handoffId,
  })
  const runIndex = view.runs.findIndex((item) => item.id === props.runId)
  if (runIndex < 0)
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: 'This execution attempt does not exist on this handoff.',
    })
  const run = view.runs[runIndex]!
  const attemptNumber = runIndex + 1

  const conversation = await getAgentConversation({
    root: props.root,
    id: run.destinationConversationId,
  }).catch(() => null)

  const attributed = attributeRunMessages({ conversation, run })
  const { store } = await openHandoffStore({ root: props.root })
  const { snapshot } = readHandoffRunSnapshot({ store, runId: run.id })

  const isActiveRun = run.status === 'running'
  const liveInspect =
    isActiveRun && conversation
      ? await props.inspectConversation(run.destinationConversationId).catch(() => null)
      : null

  const live = Boolean(
    isActiveRun &&
    liveInspect &&
    (liveInspect.busy || liveInspect.question || liveInspect.approval),
  )

  const activities: Record<string, unknown>[] = live
    ? ((liveInspect?.activities ?? []) as Record<string, unknown>[])
    : (snapshot?.activities ?? [])

  const plan = extractPlanFromActivities(activities)
  const runtimeError = live
    ? (liveInspect?.runtimeError ?? null)
    : (snapshot?.runtimeError ?? run.failure ?? null)

  const missingEvidenceReason = !conversation
    ? 'The implementation conversation was deleted; retained transcript and runtime snapshots are no longer available.'
    : run.status === 'reserved'
      ? 'This attempt is reserved and has not started executing yet.'
      : !live && activities.length === 0 && attributed.turns.length === 0
        ? (attributed.attributionNote ??
          'No runtime activity snapshot or retained turn messages are available for this historical attempt.')
        : !live && activities.length === 0
          ? 'Detailed tool-call and terminal activity was not captured for this historical attempt; showing attributed conversation messages.'
          : null

  return {
    execution: {
      runId: run.id,
      handoffId: run.handoffId,
      revision: run.revision,
      attemptNumber,
      status: run.status,
      destinationConversationId: run.destinationConversationId,
      conversationExists: Boolean(conversation),
      conversationArchived: Boolean(conversation?.archivedAt),
      modelId: run.modelId ?? liveInspect?.model ?? conversation?.modelId ?? null,
      runtime: run.runtimeKind ?? liveInspect?.runtime ?? null,
      workspaceBranch: run.workspaceBranch ?? conversation?.workspaceBranch ?? null,
      baseCommitSha: run.baseCommitSha,
      headCommitSha: run.headCommitSha,
      providerSessionId: run.providerSessionId,
      activitySessionId: run.activitySessionId,
      providerTurnId: run.providerTurnId,
      createdAt: run.createdAt,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      failure: run.failure,
      live,
      attribution: attributed.attribution,
      attributionNote: attributed.attributionNote,
      progress: live ? (liveInspect?.progress ?? '') : '',
      runtimeError,
      ownershipUncertain: Boolean(
        liveInspect &&
        'ownershipUncertain' in liveInspect &&
        (liveInspect as { ownershipUncertain?: boolean }).ownershipUncertain,
      ),
      plan,
      activities,
      turns: attributed.turns,
      question: live ? (liveInspect?.question ?? null) : null,
      approval: live ? (liveInspect?.approval ?? null) : null,
      snapshotCapturedAt: snapshot?.capturedAt ?? null,
      snapshotTruncated: snapshot?.truncated ?? false,
      missingEvidenceReason,
    },
  }
}
