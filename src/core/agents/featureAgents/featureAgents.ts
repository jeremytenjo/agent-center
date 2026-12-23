import { permanentlyDeleteActivityContext } from '../../activity/activityQueue/activityQueue'

import { ERROR_CODES, AgentCenterError } from '../../errors/AgentCenterError'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'

import { agentNameFromGoal } from '../../../modules/conversations/core/agentName/agentName'
import {
  connectedModelChoice,
  listAgentModelSettings,
  readAgentModelSettings,
} from '../agentModelSettings/agentModelSettings'

import { FEATURE_AGENT_TYPE_ID } from '../../../schemas/agentType.schema'
import type { FeatureAgent } from '../../../schemas/state.schema'
import {
  toView,
  readFeatureAgents,
  mutateAgents,
  nextAgentId,
} from './featureAgentStore/featureAgentStore'

export type FeatureAgentSummary = {
  id: string
  name: string
  goal?: string
  reasoningEffort?: string
  modelId: string
  typeId: string
  startedAt?: string
  threadId?: string
  lastActivityAt?: string
  lastAgentActivityAt?: string
  lastReadAt?: string
  pinnedAt?: string
  archivedAt?: string
  workingSince?: string
  worktreeBranch?: string
  lastError?: string
  createdAt: string
}

export type FeatureAgentsView = {
  agents: FeatureAgentSummary[]
  activeAgentId: string
}

export async function listFeatureAgents(props: {
  root: string
  featureId: string
}): Promise<FeatureAgentsView> {
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  const goal =
    bundle.feature.discovery.desiredOutcome?.trim() || bundle.feature.description?.trim()
  return toView(
    readFeatureAgents({
      state: bundle.state,
      legacyGoal: goal ? { name: bundle.feature.title, goal } : undefined,
    }),
  )
}

export async function createFeatureAgent(props: {
  root: string
  featureId: string
  requireNoExistingAgent?: boolean
  input: { name?: string; goal?: string; effort?: string; modelId?: string }
}): Promise<FeatureAgentsView> {
  const settings = await listAgentModelSettings({ root: props.root })
  const typeDefault = settings.typeDefaults[FEATURE_AGENT_TYPE_ID]
  // A requested or saved default on a provider that was never connected starts
  // on the connected default instead.
  const { settings: stored } = await readAgentModelSettings({ root: props.root })
  const start = connectedModelChoice({
    settings: stored,
    modelId: props.input.modelId || typeDefault?.modelId || settings.defaultModelId,
    effort: props.input.effort ?? typeDefault?.effort ?? settings.defaultEffort,
  })
  return mutateAgents({
    root: props.root,
    featureId: props.featureId,
    mutate: (current) => {
      if (
        props.requireNoExistingAgent &&
        current.agents.some(
          (agent) =>
            (!current.placeholder && agent.id !== 'agent-1') ||
            Boolean(
              agent.startedAt ||
              agent.threadId ||
              agent.dshSessionId ||
              agent.worktreeBranch ||
              agent.lastActivityAt ||
              agent.lastAgentActivityAt ||
              agent.messages?.length,
            ),
        )
      ) {
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message:
            'This feature already has an agent. Continue in its conversation instead.',
        })
      }
      const id = nextAgentId({ agents: current.agents })
      const goal = props.input.goal?.trim()
      const generatedName = goal ? agentNameFromGoal(goal) : ''
      const agent: FeatureAgent = {
        id,
        name:
          props.input.name?.trim() ||
          generatedName ||
          `Agent ${current.agents.length + 1}`,
        ...(goal ? { goal } : {}),
        reasoningEffort: start.effort,
        modelId: start.modelId,
        createdAt: new Date().toISOString(),
      }
      return { agents: [...current.agents, agent], activeAgentId: agent.id }
    },
  })
}

export async function renameFeatureAgent(props: {
  root: string
  featureId: string
  agentId: string
  name: string
  goal?: string
}): Promise<FeatureAgentsView> {
  const name = props.name.trim()
  const goal = props.goal?.trim()
  if (!name) throw new Error('Give the agent a name.')
  return mutateAgents({
    root: props.root,
    featureId: props.featureId,
    mutate: (current) => {
      if (!current.agents.some((agent) => agent.id === props.agentId))
        throw new Error('The selected agent no longer exists.')
      return {
        ...current,
        agents: current.agents.map((agent) =>
          agent.id === props.agentId
            ? { ...agent, name, ...(goal ? { goal } : {}) }
            : agent,
        ),
      }
    },
  })
}

export async function deleteFeatureAgent(props: {
  root: string
  featureId: string
  agentId: string
}): Promise<FeatureAgentsView> {
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  const busy = (bundle.state.agentRuns ?? []).some(
    (run) =>
      run.agentId === props.agentId && ['starting', 'running'].includes(run.status),
  )
  if (busy)
    throw new Error(
      'This agent is running a task. Finish or interrupt the run before deleting it.',
    )
  const existing = readFeatureAgents({ state: bundle.state }).agents.find(
    (agent) => agent.id === props.agentId,
  )
  if (existing)
    await permanentlyDeleteActivityContext({
      root: props.root,
      featureId: props.featureId,
      conversationId: props.agentId,
    })
  if (existing?.worktreeBranch) {
    const { removeAgentWorktree } = await import('../agentWorktrees/agentWorktrees')
    await removeAgentWorktree({
      root: props.root,
      featureId: props.featureId,
      agentId: props.agentId,
      branch: existing.worktreeBranch,
      force: true,
    }).catch(() => undefined)
  }
  return mutateAgents({
    root: props.root,
    featureId: props.featureId,
    mutate: (current) => {
      if (!current.agents.some((agent) => agent.id === props.agentId))
        throw new Error('The selected agent no longer exists.')
      const agents = current.agents.filter((agent) => agent.id !== props.agentId)
      return {
        agents,
        activeAgentId:
          current.activeAgentId === props.agentId
            ? (agents[0]?.id ?? '')
            : current.activeAgentId,
      }
    },
  })
}

export async function setActiveFeatureAgent(props: {
  root: string
  featureId: string
  agentId: string
}): Promise<FeatureAgentsView> {
  return mutateAgents({
    root: props.root,
    featureId: props.featureId,
    mutate: (current) => {
      if (!current.agents.some((agent) => agent.id === props.agentId))
        throw new Error('The selected agent no longer exists.')
      return { ...current, activeAgentId: props.agentId }
    },
  })
}

export function featureAgentById(props: {
  agents: FeatureAgent[]
  agentId?: string
  activeAgentId: string
}): FeatureAgent {
  const agent =
    props.agents.find(
      (candidate) => candidate.id === (props.agentId ?? props.activeAgentId),
    ) ?? props.agents[0]
  if (!agent) throw new Error('Keep at least one agent.')
  return agent
}
