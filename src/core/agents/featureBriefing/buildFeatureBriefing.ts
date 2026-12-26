import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import { resolvePlanApproval } from '../../approvals/resolvePlanApproval/resolvePlanApproval'
import { changedPlanSections } from '../../version/computePlanSections/computePlanSections'
import { resolveDecisions } from '../../decisions/resolveDecisions/resolveDecisions'

const MAX_DECISIONS = 20
const MAX_QUESTIONS = 10

const oneLine = (value: string, limit: number): string => {
  const collapsed = value.replace(/\s+/g, ' ').trim()
  return collapsed.length > limit ? `${collapsed.slice(0, limit - 1)}…` : collapsed
}

/**
 * A compact, deterministic briefing injected into every feature-agent turn. It
 * carries the facts an agent cannot infer from the repository: which decisions
 * are approved, which drafts await review, what changed since approval, and what
 * authority the agent has. It is rebuilt per turn so it never goes stale.
 */
export function buildFeatureBriefing(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
}): string {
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
  const changed = changedPlanSections({
    feature: props.feature,
    snapshot: latestApproval?.planSnapshot,
  })
  const openQuestions = props.feature.discovery.openQuestions.filter(
    (question) => question.status === 'open',
  )
  const lines: string[] = [
    `# Feature briefing: ${props.feature.title} (${props.feature.id})`,
    `Plan version: ${props.planVersion}`,
    `Plan approval: ${approval.approved ? 'approved' : 'NOT approved'}${approval.stale ? ` — STALE (changed: ${changed.join(', ') || 'unknown'})` : ''}${approval.currentApproval ? ` by ${approval.currentApproval.approvedBy} at ${approval.currentApproval.approvedAt}` : ''}`,
    '',
    '## Decisions (the plan of record)',
  ]
  if (resolved.decisions.length === 0) lines.push('- none yet')
  for (const entry of resolved.decisions.slice(0, MAX_DECISIONS)) {
    const superseded = entry.decision.supersededBy
      ? ` → superseded by ${entry.decision.supersededBy}`
      : ''
    lines.push(
      `- ${entry.decision.id} [${entry.effectiveStatus}] ${oneLine(entry.decision.title, 120)}: ${oneLine(entry.decision.decision, 240)}${superseded}`,
    )
  }
  lines.push('', '## Drafts awaiting human review (not in the plan)')
  if (resolved.openDrafts.length === 0) lines.push('- none')
  for (const draft of resolved.openDrafts) {
    lines.push(
      `- ${draft.id} by ${draft.author.id} (${draft.author.type})${draft.supersedes ? ` supersedes ${draft.supersedes}` : ''}: ${oneLine(draft.content.title, 120)}${draft.basedOnPlanVersion !== props.planVersion ? ' [stale against the current plan]' : ''}`,
    )
  }
  lines.push('', '## Open questions')
  if (openQuestions.length === 0) lines.push('- none')
  for (const question of openQuestions.slice(0, MAX_QUESTIONS)) {
    const proposal = props.state.questions.proposals.find(
      (candidate) => candidate.questionId === question.id,
    )
    lines.push(
      `- ${question.id}${question.blocking ? ' [blocking]' : ''} ${oneLine(question.question, 200)}${proposal ? ` — proposed answer by ${proposal.author.id}: ${oneLine(proposal.answer, 160)}` : ''}`,
    )
  }
  const rubricIds = props.feature.rubrics.map(
    (rubric) => `${rubric.id} v${rubric.version}`,
  )
  const evaluationIds = props.feature.evaluations.map((evaluation) => evaluation.id)
  lines.push(
    '',
    '## Work judged by',
    `- Rubrics: ${rubricIds.join(', ') || 'none'}`,
    `- Evaluations: ${evaluationIds.join(', ') || 'none'}`,
    '',
    '## Authority',
    '- You may propose, supersede, and withdraw decision drafts, and open questions or propose answers.',
    '- You must not approve plans, rubrics, or decisions, and you must not accept your own drafts.',
    '- Do not hand-edit decisions or open questions; use the Agent Center CLI so validation, the revision lock, and approval invalidation stay correct. Structural plan edits are validated before you report them.',
    '- A draft never changes the plan. Say what accepting it would invalidate, then let the human decide.',
    '- Approved decisions are constraints. Change them only by superseding, never by rewriting them.',
  )
  return lines.join('\n')
}
