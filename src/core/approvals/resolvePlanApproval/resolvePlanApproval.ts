import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type {
  FeatureSection,
  PlanApproval,
  SectionApproval,
} from '../../../schemas/state.schema'
import {
  PLAN_SECTIONS,
  resolveSectionCoverage,
  type SectionCoverage,
} from '../planSectionCoverage/planSectionCoverage'

/**
 * Whether the current plan is approved. An approval for the exact plan version
 * counts; otherwise every section must be signed off for its current content,
 * by a whole-plan approval whose snapshot still matches that section or by the
 * section's own sign-off. Editing one section therefore reopens only it.
 */
export function resolvePlanApproval(props: {
  feature: FeatureDefinition
  planVersion: string
  approvals: PlanApproval[]
  sectionApprovals?: SectionApproval[]
}): {
  approved: boolean
  currentApproval?: PlanApproval
  latestApproval?: PlanApproval
  stale: boolean
  approvedBySections: boolean
  /** Who covers each section's current content; null when it needs a sign-off. */
  sections: Record<FeatureSection, SectionCoverage | null>
  /** Sections whose current content no approval covers. */
  pendingSections: FeatureSection[]
} {
  const sectionApprovals = props.sectionApprovals ?? []
  const sorted = [...props.approvals].sort((left, right) =>
    left.approvedAt.localeCompare(right.approvedAt),
  )
  const latestApproval = sorted.at(-1)
  const sections = resolveSectionCoverage({
    feature: props.feature,
    planVersion: props.planVersion,
    approvals: sorted,
    sectionApprovals,
  })
  const pendingSections = PLAN_SECTIONS.filter((section) => !sections[section])
  const exact = sorted.find((approval) => approval.planVersion === props.planVersion)
  const shared = {
    ...(latestApproval ? { latestApproval } : {}),
    sections,
    pendingSections,
  }
  if (exact)
    return {
      ...shared,
      approved: true,
      currentApproval: exact,
      stale: false,
      approvedBySections: false,
    }
  if (pendingSections.length > 0)
    return {
      ...shared,
      approved: false,
      stale: sorted.length > 0 || sectionApprovals.length > 0,
      approvedBySections: false,
    }
  return {
    ...shared,
    approved: true,
    currentApproval: synthesizedApproval({
      planVersion: props.planVersion,
      coverage: PLAN_SECTIONS.map((section) => sections[section]!),
      approvals: sorted,
    }),
    stale: false,
    approvedBySections: true,
  }
}

/** The approval a plan approved part by part counts as. */
function synthesizedApproval(props: {
  planVersion: string
  coverage: SectionCoverage[]
  approvals: PlanApproval[]
}): PlanApproval {
  const newest = [...props.coverage]
    .sort((left, right) => left.approvedAt.localeCompare(right.approvedAt))
    .at(-1)!
  const planApprovals = props.approvals.filter((approval) =>
    props.coverage.some(
      (item) => item.source === 'plan' && item.approvedAt === approval.approvedAt,
    ),
  )
  return {
    planVersion: props.planVersion,
    approvedBy: newest.approvedBy,
    approvedAt: newest.approvedAt,
    // A plan counts as human-approved only if every part was approved by a human.
    actor: props.coverage.every((item) => item.actor === 'human') ? 'human' : 'agent',
    acknowledgedAssumptionIds: [
      ...new Set(planApprovals.flatMap((approval) => approval.acknowledgedAssumptionIds)),
    ].sort(),
    checklist: {
      problemUnderstood: true,
      usersIdentified: true,
      outcomeClear: true,
      worthBuilding: true,
    },
  }
}
