import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type {
  FeatureSection,
  PlanApproval,
  SectionApproval,
} from '../../../schemas/state.schema'
import {
  computePlanSections,
  type PlanSectionKey,
} from '../../version/computePlanSections/computePlanSections'

export const PLAN_SECTIONS = [
  'summary',
  'flow',
  'architecture',
  'tasks',
  'evals',
] as const

/**
 * The plan parts each sign-off covers. A sign-off stays valid while those
 * parts are unchanged, so editing tasks only asks for the Tasks sign-off again.
 * The title and description are labels, and rubrics and decisions carry their
 * own approvals, so none of them reopen a section.
 */
export const SECTION_PARTS: Record<FeatureSection, PlanSectionKey[]> = {
  summary: ['discovery', 'requirements', 'acceptanceCriteria'],
  flow: ['flows', 'screens', 'figma'],
  architecture: ['repositoryConstraints'],
  tasks: ['tasks'],
  evals: ['evaluations', 'productionEvaluations'],
}

/** The current hashes of the parts a section covers, recorded with its sign-off. */
export function sectionHashes(props: {
  feature: FeatureDefinition
  section: FeatureSection
}): Record<string, string> {
  const { sections } = computePlanSections({ feature: props.feature })
  return Object.fromEntries(
    SECTION_PARTS[props.section].map((key) => [key, sections[key]]),
  )
}

/** Who signed off a section for its current content, and through which approval. */
export type SectionCoverage = {
  section: FeatureSection
  approvedBy: string
  approvedAt: string
  actor: 'human' | 'agent'
  source: 'plan' | 'section'
  /** Set when a section sign-off (not a whole-plan approval) covers it. */
  sectionApproval?: SectionApproval
}

const matches = (props: {
  recorded: Record<string, string> | undefined
  current: Record<PlanSectionKey, string>
  section: FeatureSection
}): boolean =>
  Boolean(props.recorded) &&
  SECTION_PARTS[props.section].every(
    (key) => props.recorded?.[key] === props.current[key],
  )

/** The newest approval that covers each section's current content, if any. */
export function resolveSectionCoverage(props: {
  feature: FeatureDefinition
  planVersion: string
  approvals: PlanApproval[]
  sectionApprovals: SectionApproval[]
}): Record<FeatureSection, SectionCoverage | null> {
  const { sections: current } = computePlanSections({ feature: props.feature })
  const entries = PLAN_SECTIONS.map((section) => {
    const fromPlan: SectionCoverage[] = props.approvals
      .filter(
        (approval) =>
          approval.planVersion === props.planVersion ||
          matches({ recorded: approval.planSnapshot, current, section }),
      )
      .map((approval) => ({
        section,
        approvedBy: approval.approvedBy,
        approvedAt: approval.approvedAt,
        actor: approval.actor,
        source: 'plan',
      }))
    const fromSections: SectionCoverage[] = props.sectionApprovals
      .filter(
        (approval) =>
          approval.section === section &&
          (approval.planVersion === props.planVersion ||
            matches({ recorded: approval.sectionHashes, current, section })),
      )
      .map((approval) => ({
        section,
        approvedBy: approval.approvedBy,
        approvedAt: approval.approvedAt,
        actor: approval.actor,
        source: 'section',
        sectionApproval: approval,
      }))
    const newest = [...fromPlan, ...fromSections]
      .sort((left, right) => left.approvedAt.localeCompare(right.approvedAt))
      .at(-1)
    return [section, newest ?? null] as const
  })
  return Object.fromEntries(entries) as Record<FeatureSection, SectionCoverage | null>
}
