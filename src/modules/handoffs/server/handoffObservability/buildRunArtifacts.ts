import { getAgentConversation } from '../../../../core/agents/agentConversations/agentConversations'
import { ERROR_CODES, AgentCenterError } from '../../../../core/errors/AgentCenterError'
import type { HandoffRunArtifacts } from '../../../../schemas/handoffView.schema'
import { getHandoffView } from '../../core/handoffViews/handoffViews'
import { openHandoffStore } from '../../core/handoffWork/handoffWork'
import { readHandoffRunSnapshot } from '../../core/handoffRunSnapshots/handoffRunSnapshots'
import { attributeRunMessages } from './runAttribution'
import {
  resolveRunWorkspace,
  readCommitRangeSummary,
  SHA_RE,
} from './runWorkspace/runWorkspace'
import { collectRunFiles } from './collectRunFiles/collectRunFiles'
import { runGitDiff } from './runGitDiff/runGitDiff'
import { correlateRunTests } from './correlateRunTests/correlateRunTests'
import { collectRunMedia } from './collectRunMedia/collectRunMedia'

export async function buildRunArtifacts(props: {
  root: string
  handoffId: string
  runId: string
}): Promise<{ artifacts: HandoffRunArtifacts }> {
  const view = await getHandoffView({ root: props.root, handoffId: props.handoffId })
  const runIndex = view.runs.findIndex((item) => item.id === props.runId)
  if (runIndex < 0)
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: 'This execution attempt does not exist on this handoff.',
    })
  const run = view.runs[runIndex]!
  const attemptNumber = runIndex + 1
  const report = view.reports.find((item) => item.runId === run.id) ?? null

  const conversation = await getAgentConversation({
    root: props.root,
    id: run.destinationConversationId,
  }).catch(() => null)
  const { directory, workspace } = await resolveRunWorkspace({
    root: props.root,
    conversation,
    workspaceBranch: run.workspaceBranch,
  })
  const attributed = attributeRunMessages({ conversation, run })
  const { store } = await openHandoffStore({ root: props.root })
  const { snapshot } = readHandoffRunSnapshot({ store, runId: run.id })
  const activities = snapshot?.activities ?? []

  const hasCommitRange = Boolean(
    directory &&
    run.baseCommitSha &&
    run.headCommitSha &&
    SHA_RE.test(run.baseCommitSha) &&
    SHA_RE.test(run.headCommitSha) &&
    run.baseCommitSha !== run.headCommitSha,
  )
  const commitRangeFiles =
    hasCommitRange && directory && run.baseCommitSha && run.headCommitSha
      ? await readCommitRangeSummary({
          directory,
          baseSha: run.baseCommitSha,
          headSha: run.headCommitSha,
        })
      : new Map()

  const { files } = collectRunFiles({
    directory,
    workspace,
    attributed,
    commitRangeFiles,
    activities,
    report,
  })
  const { gitDiff } = await runGitDiff({ run, directory, hasCommitRange, attributed })
  const { testItems } = correlateRunTests({ report, activities })
  const { screenshots, attachments, browserPreviews, otherArtifacts } = collectRunMedia({
    run,
    report,
    attributed,
    directory,
    workspace,
  })

  return {
    artifacts: {
      runId: run.id,
      handoffId: run.handoffId,
      revision: run.revision,
      attemptNumber,
      status: run.status,
      destinationConversationId: run.destinationConversationId,
      conversationExists: Boolean(conversation),
      workspace,
      files,
      gitDiff,
      tests: {
        summary: {
          totalReported: testItems.length,
          reportedPassed: testItems.filter((t) => t.reportedStatus === 'passed').length,
          reportedFailed: testItems.filter((t) => t.reportedStatus === 'failed').length,
          reportedNotRun: testItems.filter((t) => t.reportedStatus === 'not_run').length,
          runtimeCorrelated: testItems.filter((t) => Boolean(t.runtimeEvidence)).length,
        },
        items: testItems,
      },
      screenshots,
      attachments,
      browserPreviews,
      otherArtifacts,
    },
  }
}
