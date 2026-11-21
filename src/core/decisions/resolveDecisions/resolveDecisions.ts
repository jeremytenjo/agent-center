import type { DecisionDraft } from '../../../schemas/decisionDraft.schema'
import type { Decision } from '../../../schemas/decision.schema'
import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { DecisionApproval, FeatureState } from '../../../schemas/state.schema'
import { hashContent } from '../../version/computePlanVersion/computePlanVersion'

export type ResolvedDecision = {
  decision: Decision
  contentHash: string
  effectiveStatus: 'proposed' | 'approved' | 'superseded'
  authoredStatus: Decision['status']
  approval?: DecisionApproval
  approvalHistory: DecisionApproval[]
  staleApproval: boolean
}

export function resolveDecisions(props: {
  feature: FeatureDefinition
  state: FeatureState
}): {
  decisions: ResolvedDecision[]
  approvedDecisions: ResolvedDecision[]
  proposedDecisions: ResolvedDecision[]
  supersededDecisions: ResolvedDecision[]
  unapprovedDecisionIds: string[]
  drafts: DecisionDraft[]
  openDrafts: DecisionDraft[]
} {
  const decisions = props.feature.decisions.map((decision) => {
    const contentHash = hashContent({ value: decision })
    const history = props.state.decisions.approvals
      .filter((approval) => approval.decisionId === decision.id)
      .sort((left, right) => left.approvedAt.localeCompare(right.approvedAt))
    const approval = history.find((candidate) => candidate.contentHash === contentHash)
    const staleApproval = history.length > 0 && !approval

    const effectiveStatus: ResolvedDecision['effectiveStatus'] =
      decision.status === 'superseded' ? 'superseded' : approval ? 'approved' : 'proposed'

    return {
      decision,
      contentHash,
      effectiveStatus,
      authoredStatus: decision.status,
      approval,
      approvalHistory: history,
      staleApproval,
    } satisfies ResolvedDecision
  })

  return {
    decisions,
    approvedDecisions: decisions.filter(
      (decision) => decision.effectiveStatus === 'approved',
    ),
    proposedDecisions: decisions.filter(
      (decision) => decision.effectiveStatus === 'proposed',
    ),
    supersededDecisions: decisions.filter(
      (decision) => decision.effectiveStatus === 'superseded',
    ),
    unapprovedDecisionIds: decisions
      .filter((decision) => decision.effectiveStatus === 'proposed')
      .map((decision) => decision.decision.id),
    drafts: props.state.decisions.drafts,
    openDrafts: props.state.decisions.drafts.filter((draft) => draft.status === 'draft'),
  }
}
