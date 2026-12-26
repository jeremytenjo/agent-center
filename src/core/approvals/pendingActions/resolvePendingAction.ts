import type {
  PendingAction,
  PendingActionChoice,
} from '../../../schemas/pendingAction.schema'
import { AUTONOMY_LABELS, type AutonomyKind } from '../../../schemas/autonomy.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'
import {
  approveAndMerge,
  findOpenMergeReview,
} from '../../agents/mergeReview/approveAndMerge/approveAndMerge'
import { grantDelegation, resolveAutonomy } from '../approvalAuthority/approvalAuthority'
import { listPendingActions } from './listPendingActions'
import { applyPendingDecision } from './applyPendingDecision'

type Bundle = Awaited<ReturnType<typeof loadFeatureBundle>>

/** The feature's pending items, with the autonomy and merge review they depend on. */
export async function loadPendingActions(props: { root: string; featureId: string }) {
  const bundle = await loadFeatureBundle(props)
  const autonomy = await resolveAutonomy({ root: props.root })
  const mergeReview = await findOpenMergeReview(props).catch(() => undefined)
  return {
    bundle,
    autonomy,
    mergeReview,
    actions: listPendingActions({
      feature: bundle.feature,
      state: bundle.state,
      planVersion: bundle.planVersion,
      autonomy,
      ...(mergeReview ? { mergeReview } : {}),
    }),
  }
}

async function delegate(props: {
  root: string
  bundle: Bundle
  action: PendingAction
  by: string
}): Promise<string> {
  if (!props.action.canDelegate)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidTransition,
      message: props.action.agentDecides
        ? 'Agents already decide this in this project.'
        : 'This item cannot be handed to the agent.',
    })
  await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.bundle.feature.id,
    stateFile: props.bundle.stateFile,
    mutate: (state) => ({
      state: grantDelegation({
        state,
        kind: props.action.kind as AutonomyKind,
        target: props.action.target,
        grantedBy: props.by,
      }).state,
      result: undefined,
    }),
  })
  return `${props.by} let the agent decide: ${props.action.title}.`
}

/**
 * Carry out the person's answer to a pending item: approve it, reject it, or
 * hand it to the agent. Recorded as the person's (`actor: 'human'`) decision;
 * the route requires the same explicit confirmation as the other approvals.
 */
export async function resolvePendingAction(props: {
  root: string
  featureId: string
  actionId: string
  choice: PendingActionChoice
  by: string
}): Promise<{ action: PendingAction; summary: string }> {
  const { bundle, mergeReview, actions } = await loadPendingActions(props)
  const action = actions.find((item) => item.id === props.actionId)
  if (!action)
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message: 'This item was already handled or no longer applies.',
    })
  if (props.choice === 'delegate')
    return { action, summary: await delegate({ ...props, bundle, action }) }
  if (props.choice === 'reject' && !action.rejectLabel)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `${action.title} cannot be rejected here.`,
    })
  if (action.kind === 'merge') {
    if (!mergeReview)
      throw new AgentCenterError({
        code: ERROR_CODES.conflict,
        message: 'There is no verified work waiting to merge.',
      })
    const result = await approveAndMerge({
      root: props.root,
      featureId: props.featureId,
      reviewId: mergeReview.id,
      approvedBy: props.by,
      expectedPlanVersion: mergeReview.planVersion,
      expectedRevisionKey: mergeReview.revisionKey,
    })
    if (result.status !== 'merged')
      throw new AgentCenterError({
        code: ERROR_CODES.conflict,
        message: result.reason ?? 'The merge could not proceed.',
      })
    return { action, summary: `${props.by} approved the merge; it is in local main.` }
  }
  const summary = await applyPendingDecision({
    root: props.root,
    bundle,
    action,
    choice: props.choice,
    by: props.by,
  })
  return { action, summary }
}

export const pendingKindLabel = (kind: PendingAction['kind']): string =>
  kind === 'unblock' ? 'Unblocking tasks' : AUTONOMY_LABELS[kind]
