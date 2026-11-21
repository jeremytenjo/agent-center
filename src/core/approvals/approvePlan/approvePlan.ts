import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { Finding } from '../../../schemas/finding.schema'
import type {
  FeatureState,
  PlanApproval,
  RubricApproval,
} from '../../../schemas/state.schema'
import { hashContent } from '../../version/computePlanVersion/computePlanVersion'
import { computePlanSections } from '../../version/computePlanSections/computePlanSections'
import { FeatureManagerError, ERROR_CODES } from '../../errors/FeatureManagerError'
import { validatePlan } from '../../validation/validatePlan/validatePlan'

export type ApprovalChecklist = {
  problemUnderstood: boolean
  usersIdentified: boolean
  outcomeClear: boolean
  worthBuilding: boolean
}

const APPROVAL_FINDING_CODES = new Set(['FM214', 'FM224', 'FM225', 'FM226'])

export function approvePlan(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
  approvedBy: string
  actor?: 'human' | 'agent'
  note?: string
  acknowledgedAssumptionIds: string[]
  checklist: ApprovalChecklist
  approveRubrics?: boolean
  additionalFindings?: Finding[]
  now?: string
}): { state: FeatureState; approval: PlanApproval; rubricApprovals: RubricApproval[] } {
  const approvedBy = props.approvedBy.trim()
  if (!approvedBy) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: 'A human approver name is required.',
    })
  }
  const checklist = props.checklist
  if (
    !checklist.problemUnderstood ||
    !checklist.usersIdentified ||
    !checklist.outcomeClear ||
    !checklist.worthBuilding
  ) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message:
        'Every approval confirmation must be checked: problem understood, users identified, outcome clear, and worth building.',
      details: { checklist },
    })
  }

  const validation = validatePlan({
    feature: props.feature,
    state: props.state,
    planVersion: props.planVersion,
  })
  const structuralErrors = [
    ...validation.findings,
    ...(props.additionalFindings ?? []),
  ].filter(
    (finding) =>
      finding.severity === 'error' &&
      finding.source !== 'approval' &&
      !APPROVAL_FINDING_CODES.has(finding.code),
  )
  if (structuralErrors.length > 0) {
    throw new FeatureManagerError({
      code: ERROR_CODES.validationFailed,
      message: `Cannot approve plan ${props.planVersion}: ${structuralErrors.length} blocking validation error(s) remain.`,
      details: { findings: structuralErrors },
    })
  }

  const acknowledged = new Set(props.acknowledgedAssumptionIds)
  const unacknowledged = validation.criticalUnvalidatedAssumptionIds.filter(
    (id) => !acknowledged.has(id),
  )
  if (unacknowledged.length > 0) {
    throw new FeatureManagerError({
      code: ERROR_CODES.validationFailed,
      message: `Critical unvalidated assumptions must be acknowledged before approval: ${unacknowledged.join(', ')}.`,
      details: {
        unacknowledgedAssumptionIds: unacknowledged,
        criticalUnvalidatedAssumptionIds: validation.criticalUnvalidatedAssumptionIds,
      },
    })
  }

  if (props.feature.rubrics.length === 0) {
    throw new FeatureManagerError({
      code: ERROR_CODES.validationFailed,
      message: 'Cannot approve a plan without a quality rubric.',
    })
  }
  if (props.feature.rubrics.some((rubric) => rubric.criteria.length === 0)) {
    throw new FeatureManagerError({
      code: ERROR_CODES.validationFailed,
      message: 'Cannot approve a plan with an empty rubric. Define criteria first.',
    })
  }

  const approvedAt = props.now ?? new Date().toISOString()
  const approval: PlanApproval = {
    planVersion: props.planVersion,
    approvedBy,
    approvedAt,
    actor: props.actor ?? 'human',
    ...(props.note ? { note: props.note } : {}),
    acknowledgedAssumptionIds: [...acknowledged].sort(),
    checklist,
    planSnapshot: computePlanSections({ feature: props.feature }).sections,
  }

  const rubricApprovals: RubricApproval[] = []
  if (props.approveRubrics !== false) {
    for (const rubric of props.feature.rubrics) {
      rubricApprovals.push({
        rubricId: rubric.id,
        rubricVersion: rubric.version,
        contentHash: hashContent({ value: rubric }),
        approvedBy,
        approvedAt,
        actor: props.actor ?? 'human',
        ...(props.note ? { note: props.note } : {}),
        planVersion: props.planVersion,
      })
    }
  }

  const state: FeatureState = {
    ...props.state,
    plan: {
      ...props.state.plan,
      approvedPlanVersion: props.planVersion,
      approvals: [...props.state.plan.approvals, approval],
    },
    rubrics: {
      ...props.state.rubrics,
      approvals: [...props.state.rubrics.approvals, ...rubricApprovals],
    },
  }

  return { state, approval, rubricApprovals }
}

export function approveRubric(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
  rubricId: string
  approvedBy: string
  actor?: 'human' | 'agent'
  note?: string
  now?: string
}): { state: FeatureState; approval: RubricApproval } {
  const rubric = props.feature.rubrics.find(
    (candidate) => candidate.id === props.rubricId,
  )
  if (!rubric) {
    throw new FeatureManagerError({
      code: ERROR_CODES.evaluationNotFound,
      message: `Rubric ${props.rubricId} does not exist in feature ${props.feature.id}.`,
      details: { rubricId: props.rubricId },
    })
  }
  const approvedBy = props.approvedBy.trim()
  if (!approvedBy) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: 'A human approver name is required.',
    })
  }

  const approval: RubricApproval = {
    rubricId: rubric.id,
    rubricVersion: rubric.version,
    contentHash: hashContent({ value: rubric }),
    approvedBy,
    approvedAt: props.now ?? new Date().toISOString(),
    actor: props.actor ?? 'human',
    ...(props.note ? { note: props.note } : {}),
    planVersion: props.planVersion,
  }

  return {
    state: {
      ...props.state,
      rubrics: {
        ...props.state.rubrics,
        approvals: [...props.state.rubrics.approvals, approval],
      },
    },
    approval,
  }
}

export function revokeCurrentRubricApprovals(props: {
  feature: FeatureDefinition
  state: FeatureState
}): { state: FeatureState; revoked: number } {
  const approvals = props.state.rubrics.approvals.filter(
    (approval) =>
      !props.feature.rubrics.some(
        (rubric) =>
          rubric.id === approval.rubricId &&
          rubric.version === approval.rubricVersion &&
          hashContent({ value: rubric }) === approval.contentHash,
      ),
  )
  return {
    state: { ...props.state, rubrics: { ...props.state.rubrics, approvals } },
    revoked: props.state.rubrics.approvals.length - approvals.length,
  }
}
