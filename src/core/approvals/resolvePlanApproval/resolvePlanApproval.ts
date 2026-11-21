import type { PlanApproval, SectionApproval } from '../../../schemas/state.schema'

const PLAN_SECTIONS = ['summary', 'flow', 'architecture', 'tasks', 'evals'] as const

export function resolvePlanApproval(props: {
  planVersion: string
  approvals: PlanApproval[]
  sectionApprovals?: SectionApproval[]
}): {
  approved: boolean
  currentApproval?: PlanApproval
  latestApproval?: PlanApproval
  stale: boolean
  approvedBySections: boolean
} {
  const sorted = [...props.approvals].sort((left, right) =>
    left.approvedAt.localeCompare(right.approvedAt),
  )
  const latestApproval = sorted.at(-1)
  const currentApproval = sorted.find(
    (approval) => approval.planVersion === props.planVersion,
  )
  if (currentApproval) {
    return {
      approved: true,
      currentApproval,
      latestApproval,
      stale: false,
      approvedBySections: false,
    }
  }

  const currentSections = (props.sectionApprovals ?? [])
    .filter((approval) => approval.planVersion === props.planVersion)
    .sort((left, right) => left.approvedAt.localeCompare(right.approvedAt))
  const complete =
    PLAN_SECTIONS.length > 0 &&
    PLAN_SECTIONS.every((section) =>
      currentSections.some((approval) => approval.section === section),
    )
  if (complete) {
    const latestSection = currentSections.at(-1)!
    return {
      approved: true,
      currentApproval: {
        planVersion: props.planVersion,
        approvedBy: latestSection.approvedBy,
        approvedAt: latestSection.approvedAt,
        // A plan counts as human-approved only if every section approval was human.
        actor: currentSections.every((approval) => approval.actor === 'human')
          ? 'human'
          : 'agent',
        acknowledgedAssumptionIds: [],
        checklist: {
          problemUnderstood: true,
          usersIdentified: true,
          outcomeClear: true,
          worthBuilding: true,
        },
      },
      latestApproval,
      stale: false,
      approvedBySections: true,
    }
  }

  return {
    approved: Boolean(currentApproval),
    ...(currentApproval ? { currentApproval } : {}),
    ...(latestApproval ? { latestApproval } : {}),
    stale: Boolean(latestApproval && !currentApproval),
    approvedBySections: false,
  }
}
