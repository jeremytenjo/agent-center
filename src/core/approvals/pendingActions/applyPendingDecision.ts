import type { PendingAction } from '../../../schemas/pendingAction.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import type { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'
import { validatePlan } from '../../validation/validatePlan/validatePlan'
import { approvePlan, approveRubric } from '../approvePlan/approvePlan'
import { approveDecision } from '../approveDecision/approveDecision'
import {
  acceptDecisionDraft,
  rejectDecisionDraft,
} from '../../decisions/decisionDrafts/decisionDrafts'
import { answerOpenQuestion } from '../../decisions/openQuestions/openQuestions'
import { reopenTask } from '../../tasks/taskLifecycle/taskReview/taskReview'
import { unblockTask } from '../../tasks/taskLifecycle/taskBlocking/taskBlocking'
import { extendTaskScope } from '../../tasks/taskScopeExtensions/taskScopeExtensions'

type Bundle = Awaited<ReturnType<typeof loadFeatureBundle>>

type DecisionProps = {
  root: string
  bundle: Bundle
  action: PendingAction
  choice: 'approve' | 'reject'
  by: string
}

const mutate = (props: DecisionProps, change: (state: FeatureState) => FeatureState) =>
  mutateFeatureState({
    activityRoot: props.root,
    featureId: props.bundle.feature.id,
    stateFile: props.bundle.stateFile,
    mutate: (state) => ({ state: change(state), result: undefined }),
  })

async function approvePlanAction(props: DecisionProps): Promise<string> {
  const { bundle } = props
  await mutate(props, (state) => {
    const validation = validatePlan({
      feature: bundle.feature,
      state,
      planVersion: bundle.planVersion,
    })
    return approvePlan({
      feature: bundle.feature,
      state,
      planVersion: bundle.planVersion,
      approvedBy: props.by,
      // The card states what approving confirms and acknowledges.
      acknowledgedAssumptionIds: validation.criticalUnvalidatedAssumptionIds,
      checklist: {
        problemUnderstood: true,
        usersIdentified: true,
        outcomeClear: true,
        worthBuilding: true,
      },
      approveRubrics: true,
    }).state
  })
  return `${props.by} approved the plan and its rubrics.`
}

async function decisionAction(props: DecisionProps): Promise<string> {
  const { bundle, action } = props
  const draft = bundle.state.decisions.drafts.find(
    (item) => item.id === action.target && item.status === 'draft',
  )
  if (draft && props.choice === 'reject') {
    await mutate(
      props,
      (state) =>
        rejectDecisionDraft({ state, draftId: draft.id, reviewedBy: props.by }).state,
    )
    return `${props.by} rejected ${draft.id}.`
  }
  if (draft) {
    await acceptDecisionDraft({
      root: props.root,
      featureId: bundle.feature.id,
      draftId: draft.id,
      acceptedBy: props.by,
      approve: true,
    })
    return `${props.by} accepted and approved ${draft.id}.`
  }
  await mutate(
    props,
    (state) =>
      approveDecision({
        feature: bundle.feature,
        state,
        decisionId: action.target,
        approvedBy: props.by,
      }).state,
  )
  return `${props.by} approved ${action.target}.`
}

async function taskAction(props: DecisionProps): Promise<string> {
  const { bundle, action } = props
  const shared = {
    root: props.root,
    feature: bundle.feature,
    stateFile: bundle.stateFile,
  }
  if (action.kind === 'reopen') {
    await reopenTask({
      ...shared,
      taskId: action.target,
      actor: props.by,
      reason: 'The plan changed this task.',
    })
    return `${props.by} reopened ${action.target}.`
  }
  if (action.kind === 'unblock') {
    await unblockTask({ ...shared, taskId: action.target, agent: props.by })
    return `${props.by} unblocked ${action.target}.`
  }
  const at = new Date().toISOString()
  await mutate(props, (state) => {
    const current = state.tasks[action.target]
    if (!current?.scopeRequest) return state
    const next =
      props.choice === 'approve'
        ? extendTaskScope({
            taskState: current,
            paths: current.scopeRequest.paths,
            addedBy: props.by,
            actor: 'human',
            at,
          })
        : { ...current, scopeRequest: undefined }
    return { ...state, tasks: { ...state.tasks, [action.target]: next } }
  })
  return props.choice === 'approve'
    ? `${props.by} allowed ${action.target} to change those files. Complete the task again.`
    : `${props.by} refused the extra files for ${action.target}. Revert those changes or move them to the task that owns them.`
}

/** Apply an approve or reject choice to a plan, rubric, decision, question or task item. */
export async function applyPendingDecision(props: DecisionProps): Promise<string> {
  const { bundle, action } = props
  if (action.kind === 'plan') return approvePlanAction(props)
  if (action.kind === 'rubrics') {
    await mutate(
      props,
      (state) =>
        approveRubric({
          feature: bundle.feature,
          state,
          planVersion: bundle.planVersion,
          rubricId: action.target,
          approvedBy: props.by,
        }).state,
    )
    return `${props.by} approved ${action.target}.`
  }
  if (action.kind === 'decisions') return decisionAction(props)
  if (action.kind === 'questions') {
    const proposal = bundle.state.questions.proposals.find(
      (item) => item.questionId === action.target,
    )
    if (!proposal)
      throw new AgentCenterError({
        code: ERROR_CODES.conflict,
        message: `${action.target} has no proposed answer.`,
      })
    await answerOpenQuestion({
      root: props.root,
      featureId: bundle.feature.id,
      questionId: action.target,
      answer: proposal.answer,
      resolvedBy: props.by,
    })
    return `${props.by} answered ${action.target}: ${proposal.answer}`
  }
  return taskAction(props)
}
