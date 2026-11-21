import type { Rubric, RubricCriterion } from '../../../schemas/evaluation.schema'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState, RubricApproval } from '../../../schemas/state.schema'
import { hashContent } from '../../version/computePlanVersion/computePlanVersion'

export type ResolvedRubric = {
  rubric: Rubric
  contentHash: string
  approved: boolean
  approval?: RubricApproval
  approvalHistory: RubricApproval[]
  stale: boolean
  criteria: RubricCriterion[]
  criticalCriteria: RubricCriterion[]
}

export function resolveRubrics(props: {
  feature: FeatureDefinition
  state: FeatureState
}): {
  rubrics: ResolvedRubric[]
  approvedRubrics: ResolvedRubric[]
  criteria: RubricCriterion[]
  approvedCriteria: RubricCriterion[]
  criticalCriteria: RubricCriterion[]
  unapprovedRubricIds: string[]
  staleRubricIds: string[]
} {
  const rubrics = props.feature.rubrics.map((rubric) => {
    const contentHash = hashContent({ value: rubric })
    const history = props.state.rubrics.approvals
      .filter((approval) => approval.rubricId === rubric.id)
      .sort((left, right) => left.approvedAt.localeCompare(right.approvedAt))
    const approval = history.find(
      (candidate) =>
        candidate.rubricVersion === rubric.version &&
        candidate.contentHash === contentHash,
    )
    const hasAnyApproval = history.length > 0
    return {
      rubric,
      contentHash,
      approved: Boolean(approval),
      approval,
      approvalHistory: history,
      stale: hasAnyApproval && !approval,
      criteria: rubric.criteria,
      criticalCriteria: rubric.criteria.filter((criterion) => criterion.critical),
    } satisfies ResolvedRubric
  })

  const approvedRubrics = rubrics.filter((rubric) => rubric.approved)
  return {
    rubrics,
    approvedRubrics,
    criteria: rubrics.flatMap((rubric) => rubric.criteria),
    approvedCriteria: approvedRubrics.flatMap((rubric) => rubric.criteria),
    criticalCriteria: rubrics.flatMap((rubric) => rubric.criticalCriteria),
    unapprovedRubricIds: rubrics
      .filter((rubric) => !rubric.approved)
      .map((rubric) => rubric.rubric.id),
    staleRubricIds: rubrics
      .filter((rubric) => rubric.stale)
      .map((rubric) => rubric.rubric.id),
  }
}
