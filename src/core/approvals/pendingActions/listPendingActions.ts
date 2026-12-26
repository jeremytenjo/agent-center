import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import type { AutonomyKind } from '../../../schemas/autonomy.schema'
import type { PendingAction } from '../../../schemas/pendingAction.schema'
import type { MergeReview } from '../../agents/mergeReview/mergeReviewStore/mergeReviewStore'
import { validatePlan } from '../../validation/validatePlan/validatePlan'
import { openDelegation, type Autonomy } from '../approvalAuthority/approvalAuthority'

type Item = Omit<PendingAction, 'canDelegate' | 'delegated' | 'agentDecides'>

const list = (values: string[]): string => values.join(', ')

function planItems(props: {
  feature: FeatureDefinition
  validation: ReturnType<typeof validatePlan>
}): Item[] {
  const { validation } = props
  const items: Item[] = []
  if (!validation.planApproval.approved) {
    const assumptions = validation.criticalUnvalidatedAssumptionIds
    items.push({
      id: 'plan',
      kind: 'plan',
      target: 'plan',
      title: 'Approve the plan',
      description: [
        `Needs sign-off: ${list(validation.planApproval.pendingSections)}.`,
        assumptions.length
          ? `Approving acknowledges the critical unvalidated assumptions ${list(assumptions)}.`
          : '',
        'Approving also approves the rubrics.',
      ]
        .filter(Boolean)
        .join(' '),
      approveLabel: 'Approve plan',
    })
    return items
  }
  for (const rubric of validation.rubrics.rubrics.filter((item) => !item.approved))
    items.push({
      id: `rubric:${rubric.rubric.id}`,
      kind: 'rubrics',
      target: rubric.rubric.id,
      title: `Approve rubric ${rubric.rubric.id}`,
      description: `${rubric.rubric.title} v${rubric.rubric.version}, ${rubric.rubric.criteria.length} criteria.`,
      approveLabel: 'Approve rubric',
    })
  return items
}

function decisionItems(props: {
  state: FeatureState
  validation: ReturnType<typeof validatePlan>
}): Item[] {
  const drafts: Item[] = props.state.decisions.drafts
    .filter((draft) => draft.status === 'draft')
    .map((draft) => ({
      id: `decision:${draft.id}`,
      kind: 'decisions',
      target: draft.id,
      title:
        `${draft.supersedes ? `Replace ${draft.supersedes} with` : 'Decide'} ${draft.id}: ${draft.content.title}`.slice(
          0,
          200,
        ),
      description: draft.content.decision.slice(0, 2000),
      approveLabel: 'Accept',
      rejectLabel: 'Reject',
    }))
  const proposed: Item[] = props.validation.decisions.decisions
    .filter((decision) => decision.effectiveStatus === 'proposed')
    .map((decision) => ({
      id: `decision:${decision.decision.id}`,
      kind: 'decisions',
      target: decision.decision.id,
      title: `Approve ${decision.decision.id}: ${decision.decision.title}`.slice(0, 200),
      description: decision.decision.decision.slice(0, 2000),
      approveLabel: 'Approve',
    }))
  return [...drafts, ...proposed]
}

function questionItems(props: {
  feature: FeatureDefinition
  state: FeatureState
}): Item[] {
  return props.feature.discovery.openQuestions
    .filter((question) => question.status === 'open')
    .flatMap((question) => {
      const proposal = props.state.questions.proposals.find(
        (item) => item.questionId === question.id,
      )
      if (!proposal) return []
      return [
        {
          id: `question:${question.id}`,
          kind: 'questions' as const,
          target: question.id,
          title: `${question.id}: ${question.question}`.slice(0, 200),
          description: `Proposed answer: ${proposal.answer}`.slice(0, 2000),
          approveLabel: 'Use this answer',
        },
      ]
    })
}

function taskItems(props: {
  state: FeatureState
  validation: ReturnType<typeof validatePlan>
}): Item[] {
  return props.validation.readiness.tasks.flatMap((readiness): Item[] => {
    const { task, state } = readiness
    if (state.scopeRequest)
      return [
        {
          id: `scope:${task.id}`,
          kind: 'scope',
          target: task.id,
          title: `Let ${task.id} change ${state.scopeRequest.paths.length} more file${state.scopeRequest.paths.length === 1 ? '' : 's'}`,
          description: `${task.title}: ${list(state.scopeRequest.paths)}.`.slice(0, 2000),
          approveLabel: 'Allow files',
          rejectLabel: 'Refuse',
        },
      ]
    if (
      readiness.planConflict &&
      ['implemented', 'in_review', 'verified'].includes(state.status)
    )
      return [
        {
          id: `reopen:${task.id}`,
          kind: 'reopen',
          target: task.id,
          title: `Reopen ${task.id}: the plan changed this task`,
          description: `${task.title} was ${state.status.replace('_', ' ')} under an earlier plan. Reopening sends it back for changes.`,
          approveLabel: 'Reopen task',
        },
      ]
    if (state.status === 'blocked')
      return [
        {
          id: `unblock:${task.id}`,
          kind: 'unblock',
          target: task.id,
          title: `Unblock ${task.id}`,
          description:
            `${task.title}: ${state.blockedReason ?? 'No reason recorded.'}`.slice(
              0,
              2000,
            ),
          approveLabel: 'Unblock',
        },
      ]
    return []
  })
}

/**
 * Everything the feature is waiting on, newest concerns first: the plan, its
 * rubrics and decisions, proposed answers, task scope and reopen requests,
 * blocked tasks, and verified work waiting to merge. Each comes with whether
 * the person may hand it to the agent and whether agents already decide it.
 */
export function listPendingActions(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
  autonomy: Autonomy
  mergeReview?: MergeReview
}): PendingAction[] {
  const validation = validatePlan(props)
  const items: Item[] = [
    ...planItems({ feature: props.feature, validation }),
    ...decisionItems({ state: props.state, validation }),
    ...questionItems(props),
    ...taskItems({ state: props.state, validation }),
  ]
  if (props.mergeReview)
    items.push({
      id: 'merge',
      kind: 'merge',
      target: 'merge',
      title: 'Merge the verified work into local main',
      description: (props.mergeReview.blockedReason
        ? `Last attempt was blocked: ${props.mergeReview.blockedReason}`
        : props.mergeReview.summary
      ).slice(0, 2000),
      approveLabel: 'Approve and merge',
    })
  return items.map((item) => {
    const kind = item.kind === 'unblock' ? undefined : (item.kind as AutonomyKind)
    const agentDecides = kind ? props.autonomy[kind] === 'agent' : true
    return {
      ...item,
      agentDecides,
      canDelegate: Boolean(kind) && !agentDecides,
      delegated: kind
        ? Boolean(openDelegation({ state: props.state, kind, target: item.target }))
        : false,
    }
  })
}
