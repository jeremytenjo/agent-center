import type {
  FeatureSection,
  FeatureState,
  SectionApproval,
} from '../../../schemas/state.schema'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import { sectionHashes } from '../planSectionCoverage/planSectionCoverage'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'

export function approveSection(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
  section: FeatureSection
  approvedBy: string
  actor?: 'human' | 'agent'
  note?: string
  now?: string
}): { state: FeatureState; approval: SectionApproval } {
  const approvedBy = props.approvedBy.trim()
  if (!approvedBy) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A human approver name is required.',
    })
  }

  const approval: SectionApproval = {
    section: props.section,
    planVersion: props.planVersion,
    sectionHashes: sectionHashes({ feature: props.feature, section: props.section }),
    approvedBy,
    approvedAt: props.now ?? new Date().toISOString(),
    actor: props.actor ?? 'human',
    ...(props.note ? { note: props.note } : {}),
  }

  return {
    state: {
      ...props.state,
      sectionApprovals: [
        // The newest sign-off replaces older ones for the same section.
        ...props.state.sectionApprovals.filter(
          (candidate) => candidate.section !== props.section,
        ),
        approval,
      ],
    },
    approval,
  }
}
