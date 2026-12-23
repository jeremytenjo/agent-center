import type { Finding } from '../../../schemas/finding.schema'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import {
  ResolvedProductionEvaluation,
  ResolvedEvaluation,
  resolveEvaluationStatus,
} from '../../evaluation/resolveEvaluationStatus/resolveEvaluationStatus'
import {
  buildTaskStopPolicy,
  type TaskStopPolicy,
} from '../../context/buildTaskStopPolicy/buildTaskStopPolicy'
import { changedPlanSections } from '../../version/computePlanSections/computePlanSections'
import {
  deriveFeatureStage,
  isFeatureArchived,
} from '../../features/deriveFeatureStage/deriveFeatureStage'
import type { FeatureValidation } from '../../validation/validateFeature/validateFeature'
import type { EvaluationResult } from '../../../schemas/evaluation.schema'

export type FeatureBlocker = {
  code: string
  message: string
  entityType?: string
  entityId?: string
  severity: 'error' | 'warning'
}

export type FeatureSummaryView = {
  id: string
  title: string
  description: string
  status: string
  planVersion: string
  stateRevision: number
  merge: { status: 'merged' | 'unmerged' | 'unknown'; reason: string }
  owners: string[]
  tags: string[]
  /** Feature-agent worktree branches recorded for this feature. */
  branches: string[]
  approval: {
    approved: boolean
    stale: boolean
    approvedBy?: string
    approvedAt?: string
    approvedPlanVersion?: string
    changedSections: string[]
    snapshotAvailable: boolean
    rubricsApproved: boolean
    pendingDecisionCount: number
  }
  taskProgress: {
    total: number
    verified: number
    percentVerified: number
    counts: FeatureValidation['progress']['counts']
  }
  blockers: FeatureBlocker[]
  blockerCount: number
  pinnedAt?: string
  findingCounts: { errors: number; warnings: number }
  latestEvaluation: {
    overall: string
    latestRunAt: string | null
    hasCriticalFailure: boolean
    productionOutcome: string
  }
}

export type FeatureDetailView = {
  summary: FeatureSummaryView
  feature: FeatureDefinition
  planVersion: string
  stateRevision: number
  approval: FeatureSummaryView['approval']
  approvalHistory: FeatureState['plan']['approvals']
  sectionApprovals: FeatureState['sectionApprovals']
  validation: {
    findings: Finding[]
    errors: Finding[]
    warnings: Finding[]
    blocking: boolean
    criticalUnvalidatedAssumptionIds: string[]
    blockingQuestionIds: string[]
  }
  rubrics: FeatureValidation['rubrics']['rubrics']
  decisions: FeatureValidation['decisions']['decisions']
  decisionDrafts: FeatureState['decisions']['drafts']
  questionProposals: FeatureState['questions']['proposals']
  tasks: FeatureValidation['readiness']['tasks']
  progress: FeatureValidation['progress']
  evaluations: ReturnType<typeof resolveEvaluationStatus>['evaluations']
  productionEvaluations: ReturnType<
    typeof resolveEvaluationStatus
  >['productionEvaluations']
  evaluationRuns: FeatureState['evaluationRuns']
  productionRuns: FeatureState['productionRuns']
  regressionCases: FeatureState['regressionCases']
  evaluationOverall: ReturnType<typeof resolveEvaluationStatus>
  taskStopPolicies: Record<string, TaskStopPolicy>
  repository?: FeatureValidation['repository']
}

export function buildFeatureSummary(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
  validation: FeatureValidation
  merge?: { status: 'merged' | 'unmerged' | 'unknown'; reason: string }
}): { summary: FeatureSummaryView } {
  const evaluation = resolveEvaluationStatus({
    feature: props.feature,
    state: props.state,
  })
  const blockers: FeatureBlocker[] = []
  const {
    stage,
    merge,
    changedSections,
    latestApproval,
    rubricsApproved,
    pendingDecisionCount,
    currentApproval,
    productionOutcome,
  } = summarizeFeatureReadiness({ props, blockers, evaluation })

  return {
    summary: {
      id: props.feature.id,
      title: props.feature.title,
      description: props.feature.description,
      status: stage,
      planVersion: props.planVersion,
      stateRevision: props.state.revision,
      merge,
      pinnedAt: props.state.pinnedAt,
      owners: props.feature.metadata.owners,
      tags: props.feature.metadata.tags,
      branches: [
        ...new Set([
          `ac/${props.feature.id}/feature`,
          ...(props.state.featureAgents ?? [])
            .map((agent) => agent.worktreeBranch)
            .filter((branch): branch is string => Boolean(branch)),
        ]),
      ].sort(),
      approval: {
        approved: props.validation.planApproval.approved,
        stale: props.validation.planApproval.stale,
        changedSections,
        snapshotAvailable: Boolean(latestApproval?.planSnapshot),
        rubricsApproved,
        pendingDecisionCount,
        ...(currentApproval
          ? {
              approvedBy: currentApproval.approvedBy,
              approvedAt: currentApproval.approvedAt,
              approvedPlanVersion: currentApproval.planVersion,
            }
          : {}),
      },
      taskProgress: {
        total: props.validation.progress.total,
        verified: props.validation.progress.verified,
        percentVerified: props.validation.progress.percentVerified,
        counts: props.validation.progress.counts,
      },
      blockers: blockers.slice(0, 12),
      blockerCount: blockers.length,
      findingCounts: {
        errors: props.validation.errors.length,
        warnings: props.validation.warnings.length,
      },
      latestEvaluation: {
        overall: evaluation.overall,
        latestRunAt: evaluation.latestRunAt,
        hasCriticalFailure: evaluation.hasCriticalFailure,
        productionOutcome,
      },
    },
  }
}

function summarizeFeatureReadiness({
  props,
  blockers,
  evaluation,
}: {
  props: Parameters<typeof buildFeatureSummary>[0]
  blockers: FeatureBlocker[]
  evaluation: {
    evaluations: ResolvedEvaluation[]
    productionEvaluations: ResolvedProductionEvaluation[]
    overall: EvaluationResult | 'not_run'
    hasCriticalFailure: boolean
    latestRunAt: string | null
  }
}) {
  for (const finding of props.validation.errors) {
    blockers.push({
      code: finding.code,
      message: finding.message,
      entityType: finding.entityType,
      entityId: finding.entityId,
      severity: 'error',
    })
  }
  for (const blocker of props.validation.progress.blockers) {
    if (
      blocker.code === 'DEPENDENCY_NOT_VERIFIED' ||
      blocker.code === 'PLAN_NOT_APPROVED' ||
      blocker.code === 'PLAN_STALE'
    ) {
      continue
    }
    if (
      blockers.some(
        (candidate) =>
          candidate.code === blocker.code && candidate.entityId === blocker.entityId,
      )
    ) {
      continue
    }
    blockers.push({
      code: blocker.code,
      message: blocker.message,
      entityId: blocker.entityId,
      severity: 'warning',
    })
  }
  const currentApproval = props.validation.planApproval.currentApproval
  const latestApproval = props.validation.planApproval.latestApproval
  const rubricsApproved = props.validation.rubrics.rubrics.every(
    (rubric) => rubric.approved,
  )
  const flowApproved = props.state.sectionApprovals.some(
    (approval) =>
      approval.section === 'flow' && approval.planVersion === props.planVersion,
  )
  const architectureApproved = props.state.sectionApprovals.some(
    (approval) =>
      approval.section === 'architecture' && approval.planVersion === props.planVersion,
  )
  const tasksApproved = props.state.sectionApprovals.some(
    (approval) =>
      approval.section === 'tasks' && approval.planVersion === props.planVersion,
  )
  const evalsApproved = props.state.sectionApprovals.some(
    (approval) =>
      approval.section === 'evals' && approval.planVersion === props.planVersion,
  )
  const summaryApproved = props.state.sectionApprovals.some(
    (approval) =>
      approval.section === 'summary' && approval.planVersion === props.planVersion,
  )
  const pendingDecisionCount = props.validation.decisions.decisions.filter(
    (decision) => decision.effectiveStatus === 'proposed',
  ).length
  const stage = deriveFeatureStage({
    feature: props.feature,
    planApproved: props.validation.planApproval.approved,
    rubricsApproved,
    decisionsApproved: pendingDecisionCount === 0,
    flowApproved,
    architectureApproved,
    tasksApproved,
    evalsApproved,
    summaryApproved,
    tasks: props.validation.readiness.tasks,
    mergeStatus: props.merge?.status ?? 'unknown',
    archived: isFeatureArchived(props.state),
    verificationCurrent:
      props.validation.errors.length === 0 &&
      evaluation.evaluations.every(
        (item) =>
          item.latestResult === 'pass' &&
          item.latestRun?.planVersion === props.planVersion,
      ),
  })
  const merge = props.merge ?? {
    status: 'unknown' as const,
    reason: 'Merge evidence is unavailable.',
  }
  if (stage === 'verified')
    blockers.push({
      code: 'MERGE_GATE',
      message:
        merge.status !== 'merged'
          ? merge.reason
          : 'Current-plan verification or evaluation evidence is incomplete.',
      severity: 'warning',
    })
  const changedSections = props.validation.planApproval.stale
    ? changedPlanSections({
        feature: props.feature,
        snapshot: latestApproval?.planSnapshot,
      })
    : []
  const productionOutcome =
    evaluation.productionEvaluations.at(-1)?.outcomeAssessment ?? 'not_measured'
  return {
    stage,
    merge,
    changedSections,
    latestApproval,
    rubricsApproved,
    pendingDecisionCount,
    currentApproval,
    productionOutcome,
  }
}
export function buildFeatureDetail(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
  validation: FeatureValidation
  merge?: { status: 'merged' | 'unmerged' | 'unknown'; reason: string }
}): { detail: FeatureDetailView } {
  const { summary } = buildFeatureSummary(props)
  const evaluation = resolveEvaluationStatus({
    feature: props.feature,
    state: props.state,
  })
  const taskStopPolicies = Object.fromEntries(
    props.feature.tasks.map((task) => [
      task.id,
      buildTaskStopPolicy({
        feature: props.feature,
        state: props.state,
        planVersion: props.planVersion,
        taskId: task.id,
      }).stopPolicy,
    ]),
  )
  return {
    detail: {
      summary,
      feature: props.feature,
      planVersion: props.planVersion,
      stateRevision: props.state.revision,
      approval: summary.approval,
      approvalHistory: [...props.state.plan.approvals].sort((left, right) =>
        right.approvedAt.localeCompare(left.approvedAt),
      ),
      sectionApprovals: [...props.state.sectionApprovals].sort((left, right) =>
        right.approvedAt.localeCompare(left.approvedAt),
      ),
      validation: {
        findings: props.validation.findings,
        errors: props.validation.errors,
        warnings: props.validation.warnings,
        blocking: props.validation.blocking,
        criticalUnvalidatedAssumptionIds:
          props.validation.criticalUnvalidatedAssumptionIds,
        blockingQuestionIds: props.validation.blockingQuestionIds,
      },
      rubrics: props.validation.rubrics.rubrics,
      decisions: props.validation.decisions.decisions,
      decisionDrafts: props.state.decisions.drafts,
      questionProposals: props.state.questions.proposals,
      tasks: props.validation.readiness.tasks,
      progress: props.validation.progress,
      evaluations: evaluation.evaluations,
      productionEvaluations: evaluation.productionEvaluations,
      evaluationRuns: [...props.state.evaluationRuns].sort((left, right) =>
        right.recordedAt.localeCompare(left.recordedAt),
      ),
      productionRuns: [...props.state.productionRuns].sort((left, right) =>
        right.recordedAt.localeCompare(left.recordedAt),
      ),
      regressionCases: [...props.state.regressionCases].sort((left, right) =>
        right.promotedAt.localeCompare(left.promotedAt),
      ),
      evaluationOverall: evaluation,
      taskStopPolicies,
      repository: props.validation.repository,
    },
  }
}
