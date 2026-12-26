import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import { resolvePlanApproval } from '../../approvals/resolvePlanApproval/resolvePlanApproval'
import { changedPlanSections } from '../../version/computePlanSections/computePlanSections'
import { resolveDecisions } from '../resolveDecisions/resolveDecisions'

const oneLine = (value: string, limit = 220): string => {
  const collapsed = value.replace(/\s+/g, ' ').trim()
  return collapsed.length > limit ? `${collapsed.slice(0, limit - 1)}…` : collapsed
}

/**
 * The bounded, machine-readable view an agent needs before touching decisions:
 * effective status, approval, drafts, open questions, and what changed since the
 * last human approval.
 */
export function buildDecisionDossier(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
}): {
  featureId: string
  planVersion: string
  approval: {
    approved: boolean
    stale: boolean
    approvedBy?: string
    approvedAt?: string
    changedSections: string[]
  }
  decisions: {
    id: string
    title: string
    effectiveStatus: string
    authoredStatus: string
    contentHash: string
    approvedBy?: string
    supersededBy?: string
    decision: string
  }[]
  drafts: {
    id: string
    title: string
    author: string
    authorType: string
    createdAt: string
    supersedes?: string
    basedOnPlanVersion: string
    staleAgainstPlan: boolean
  }[]
  openQuestions: { id: string; question: string; blocking: boolean; answer?: string }[]
  questionProposals: {
    questionId: string
    answer: string
    author: string
    createdAt: string
  }[]
} {
  const resolved = resolveDecisions({ feature: props.feature, state: props.state })
  const approval = resolvePlanApproval({
    feature: props.feature,
    planVersion: props.planVersion,
    approvals: props.state.plan.approvals,
    sectionApprovals: props.state.sectionApprovals,
  })
  const latestApproval = [...props.state.plan.approvals]
    .sort((left, right) => left.approvedAt.localeCompare(right.approvedAt))
    .at(-1)
  const changedSections = approval.stale
    ? changedPlanSections({
        feature: props.feature,
        snapshot: latestApproval?.planSnapshot,
      })
    : []
  return {
    featureId: props.feature.id,
    planVersion: props.planVersion,
    approval: {
      approved: approval.approved,
      stale: approval.stale,
      ...(approval.currentApproval
        ? {
            approvedBy: approval.currentApproval.approvedBy,
            approvedAt: approval.currentApproval.approvedAt,
          }
        : {}),
      changedSections,
    },
    decisions: resolved.decisions.map((entry) => ({
      id: entry.decision.id,
      title: oneLine(entry.decision.title, 160),
      effectiveStatus: entry.effectiveStatus,
      authoredStatus: entry.authoredStatus,
      contentHash: entry.contentHash,
      ...(entry.approval ? { approvedBy: entry.approval.approvedBy } : {}),
      ...(entry.decision.supersededBy
        ? { supersededBy: entry.decision.supersededBy }
        : {}),
      decision: oneLine(entry.decision.decision),
    })),
    drafts: resolved.openDrafts.map((draft) => ({
      id: draft.id,
      title: oneLine(draft.content.title, 160),
      author: draft.author.id,
      authorType: draft.author.type,
      createdAt: draft.createdAt,
      ...(draft.supersedes ? { supersedes: draft.supersedes } : {}),
      basedOnPlanVersion: draft.basedOnPlanVersion,
      staleAgainstPlan: draft.basedOnPlanVersion !== props.planVersion,
    })),
    openQuestions: props.feature.discovery.openQuestions
      .filter((question) => question.status === 'open')
      .map((question) => ({
        id: question.id,
        question: oneLine(question.question),
        blocking: question.blocking,
        ...(question.answer ? { answer: oneLine(question.answer) } : {}),
      })),
    questionProposals: props.state.questions.proposals.map((proposal) => ({
      questionId: proposal.questionId,
      answer: oneLine(proposal.answer),
      author: proposal.author.id,
      createdAt: proposal.createdAt,
    })),
  }
}
