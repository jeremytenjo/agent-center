import type {
  FeatureSection,
  FeatureState,
  SectionApproval,
} from '../../../schemas/state.schema'
import { FeatureManagerError, ERROR_CODES } from '../../errors/FeatureManagerError'

export function approveSection(props: {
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
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: 'A human approver name is required.',
    })
  }

  const approval: SectionApproval = {
    section: props.section,
    planVersion: props.planVersion,
    approvedBy,
    approvedAt: props.now ?? new Date().toISOString(),
    actor: props.actor ?? 'human',
    ...(props.note ? { note: props.note } : {}),
  }

  return {
    state: {
      ...props.state,
      sectionApprovals: [
        ...props.state.sectionApprovals.filter(
          (candidate) =>
            candidate.section !== props.section ||
            candidate.planVersion !== props.planVersion,
        ),
        approval,
      ],
    },
    approval,
  }
}
