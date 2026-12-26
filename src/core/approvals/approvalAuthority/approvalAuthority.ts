import { randomUUID } from 'node:crypto'

import {
  DEFAULT_AUTONOMY,
  AUTONOMY_LABELS,
  type AutonomyChoice,
  type AutonomyDelegation,
  type AutonomyKind,
} from '../../../schemas/autonomy.schema'
import type { FeatureState } from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { readProjectConfig } from '../../repositories/projectConfig/projectConfig'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'

export type Autonomy = Record<AutonomyKind, AutonomyChoice>

/** Who decides each kind in this project: `features.autonomy` over the defaults. */
export async function resolveAutonomy(props: { root: string }): Promise<Autonomy> {
  const result = await readProjectConfig({ root: props.root }).catch(() => null)
  return { ...DEFAULT_AUTONOMY, ...result?.config.features?.autonomy }
}

/** The person's unused hand-off of one item to the agents, if there is one. */
export function openDelegation(props: {
  state: FeatureState
  kind: AutonomyKind
  target: string
}): AutonomyDelegation | undefined {
  return (props.state.delegations ?? []).find(
    (item) => item.kind === props.kind && item.target === props.target && !item.usedAt,
  )
}

/** Record that the person handed one pending item to the feature's agents. */
export function grantDelegation(props: {
  state: FeatureState
  kind: AutonomyKind
  target: string
  grantedBy: string
  now?: string
}): { state: FeatureState; delegation: AutonomyDelegation } {
  const existing = openDelegation(props)
  if (existing) return { state: props.state, delegation: existing }
  const delegation: AutonomyDelegation = {
    id: randomUUID(),
    kind: props.kind,
    target: props.target,
    grantedBy: props.grantedBy,
    grantedAt: props.now ?? new Date().toISOString(),
  }
  return {
    state: {
      ...props.state,
      delegations: [...(props.state.delegations ?? []), delegation],
    },
    delegation,
  }
}

/**
 * Check that an agent may make this decision: the project leaves the kind to
 * agents, or the person handed this item to them. A hand-off is used up here.
 * Throws with the reason, and how to get the decision made, when it may not.
 */
export function authorizeAgentDecision(props: {
  state: FeatureState
  autonomy: Autonomy
  kind: AutonomyKind
  target: string
  agent: string
  now?: string
}): { state: FeatureState; via: 'policy' | 'delegation' } {
  if (props.autonomy[props.kind] === 'agent') return { state: props.state, via: 'policy' }
  const delegation = openDelegation(props)
  if (!delegation)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `${AUTONOMY_LABELS[props.kind]} is the person's decision in this project. Ask them in the chat: Agent Center shows them a button to approve it or to let you decide.`,
      details: { kind: props.kind, target: props.target },
    })
  const at = props.now ?? new Date().toISOString()
  return {
    state: {
      ...props.state,
      delegations: (props.state.delegations ?? []).map((item) =>
        item.id === delegation.id ? { ...item, usedAt: at, usedBy: props.agent } : item,
      ),
    },
    via: 'delegation',
  }
}

/** Who is approving: the person (directly or through their explicit instruction) or an agent deciding itself. */
export type Approver = { by: string; actor: 'human' | 'agent' }

/**
 * Run an approval for `approver`. A person's approval runs as is. An agent's
 * runs only when the project leaves the kind to agents or the person handed
 * this item over; a hand-off is marked used once the approval succeeded.
 */
export async function withApprovalAuthority<T>(props: {
  root: string
  featureId: string
  approver: Approver
  kind: AutonomyKind
  target: string
  run: () => Promise<T>
}): Promise<T> {
  if (props.approver.actor === 'human') return props.run()
  const autonomy = await resolveAutonomy({ root: props.root })
  if (autonomy[props.kind] === 'agent') return props.run()
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  // Throws with the way forward when there is no hand-off.
  authorizeAgentDecision({
    state: bundle.state,
    autonomy,
    kind: props.kind,
    target: props.target,
    agent: props.approver.by,
  })
  const result = await props.run()
  const current = await loadFeatureBundle({
    root: props.root,
    featureId: props.featureId,
  })
  await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.featureId,
    stateFile: current.stateFile,
    mutate: (state) => {
      const delegation = openDelegation({ state, kind: props.kind, target: props.target })
      if (!delegation) return { state, result: undefined }
      return {
        state: authorizeAgentDecision({
          state,
          autonomy,
          kind: props.kind,
          target: props.target,
          agent: props.approver.by,
        }).state,
        result: undefined,
      }
    },
  })
  return result
}
