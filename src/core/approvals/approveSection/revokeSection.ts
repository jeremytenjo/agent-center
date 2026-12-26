import type { FeatureSection, FeatureState } from '../../../schemas/state.schema'

/** Remove a section's own sign-offs; a whole-plan approval is revoked separately. */
export function revokeSection(props: { state: FeatureState; section: FeatureSection }): {
  state: FeatureState
  revoked: boolean
} {
  const next = props.state.sectionApprovals.filter(
    (approval) => approval.section !== props.section,
  )
  return {
    state: { ...props.state, sectionApprovals: next },
    revoked: next.length !== props.state.sectionApprovals.length,
  }
}
