import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { DecisionApproval, FeatureState } from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { hashContent } from '../../version/computePlanVersion/computePlanVersion'

export function approveDecision(props: {
  feature: FeatureDefinition
  state: FeatureState
  decisionId: string
  approvedBy: string
  actor?: 'human' | 'agent'
  note?: string
  now?: string
}): { state: FeatureState; approval: DecisionApproval } {
  const decision = props.feature.decisions.find(
    (candidate) => candidate.id === props.decisionId,
  )
  if (!decision) {
    throw new AgentCenterError({
      code: ERROR_CODES.decisionNotFound,
      message: `Decision ${props.decisionId} does not exist in feature ${props.feature.id}.`,
      details: { decisionId: props.decisionId },
    })
  }
  if (decision.status === 'superseded') {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidTransition,
      message: `Superseded decision ${decision.id} cannot be approved.`,
    })
  }
  // Only a blocking question holds up decisions; others can be answered later.
  const unresolved = props.feature.discovery.openQuestions.filter(
    (question) => question.status === 'open' && question.blocking,
  )
  if (unresolved.length > 0) {
    throw new AgentCenterError({
      code: ERROR_CODES.validationFailed,
      message: `Blocking open questions must be answered or removed before approving a decision: ${unresolved
        .map((question) => question.id)
        .join(', ')}.`,
      details: { openQuestionIds: unresolved.map((question) => question.id) },
    })
  }

  const approvedBy = props.approvedBy.trim()
  if (!approvedBy) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A human approver name is required.',
    })
  }

  const approval: DecisionApproval = {
    decisionId: decision.id,
    contentHash: hashContent({ value: decision }),
    approvedBy,
    approvedAt: props.now ?? new Date().toISOString(),
    actor: props.actor ?? 'human',
    ...(props.note ? { note: props.note } : {}),
  }

  return {
    state: {
      ...props.state,
      decisions: {
        ...props.state.decisions,
        approvals: [...props.state.decisions.approvals, approval],
      },
    },
    approval,
  }
}
