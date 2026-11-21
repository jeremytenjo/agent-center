import type { FeatureSection, FeatureState } from '../../../schemas/state.schema'

export function revokeSection(props: {
  state: FeatureState
  planVersion: string
  section: FeatureSection
}): { state: FeatureState; revoked: boolean } {
  const next = props.state.sectionApprovals.filter(
    (approval) =>
      approval.section !== props.section || approval.planVersion !== props.planVersion,
  )
  return {
    state: { ...props.state, sectionApprovals: next },
    revoked: next.length !== props.state.sectionApprovals.length,
  }
}
