import type {
  FeatureAgent,
  FeatureState,
  FeatureAgentMessage,
} from '../../../../schemas/state.schema'
import { followDefaultModelId } from '../../../../modules/providers/core/agentModels/agentModels'
import { FEATURE_AGENT_TYPE_ID } from '../../../../schemas/agentType.schema'
import type { DevelopmentSession } from '../../../../schemas/activity.schema'
import { loadFeatureBundle } from '../../../features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../../repositories/stateRepository/stateRepository'
import { randomUUID } from 'node:crypto'
import type { FeatureAgentSummary, FeatureAgentsView } from '../featureAgents'

type FeatureAgentsState = {
  agents: FeatureAgent[]
  activeAgentId: string
  placeholder?: boolean
}

export const messageLimit = 200

export function readFeatureAgents(props: {
  state: FeatureState
  legacyGoal?: { name?: string; goal?: string }
}): FeatureAgentsState {
  const legacyName = props.legacyGoal?.name?.trim()
  const legacyGoal = props.legacyGoal?.goal?.trim()
  const normalizeAgent = (agent: FeatureAgent): FeatureAgent => ({
    ...agent,
    reasoningEffort: agent.reasoningEffort ?? 'medium',
  })
  const applyLegacyGoal = (agent: FeatureAgent): FeatureAgent => {
    const normalized = normalizeAgent(agent)
    if (normalized.goal || !legacyGoal || !/^Agent \d+$/.test(normalized.name))
      return normalized
    return { ...normalized, name: legacyName || normalized.name, goal: legacyGoal }
  }
  if (props.state.featureAgents?.length) {
    const agents = props.state.featureAgents.map(applyLegacyGoal)
    const active =
      agents.find((agent) => agent.id === props.state.activeFeatureAgentId) ?? agents[0]
    return { agents, activeAgentId: active.id }
  }
  const legacyStarted = Boolean(
    props.state.featureAgentThreadId ||
    props.state.featureAgentDshSessionId ||
    props.state.featureAgentMessages?.length,
  )
  const legacy: FeatureAgent = {
    id:
      props.state.featureAgents?.length === 0 && props.state.activeFeatureAgentId
        ? props.state.activeFeatureAgentId
        : 'agent-1',
    name: legacyName || 'Agent 1',
    reasoningEffort: 'medium',
    ...(legacyGoal ? { goal: legacyGoal } : {}),
    // No saved model: follow the connected default when the agent runs.
    modelId: props.state.featureAgentModel || followDefaultModelId,
    createdAt: props.state.updatedAt,
    ...(legacyStarted ? { startedAt: props.state.updatedAt } : {}),
    ...(props.state.featureAgentThreadId
      ? { threadId: props.state.featureAgentThreadId }
      : {}),
    ...(props.state.featureAgentDshSessionId
      ? { dshSessionId: props.state.featureAgentDshSessionId }
      : {}),
    ...(props.state.featureAgentMessages?.length
      ? { messages: props.state.featureAgentMessages }
      : {}),
  }
  return { agents: [legacy], activeAgentId: legacy.id, placeholder: true }
}

const activeAgent = (props: {
  agents: FeatureAgent[]
  activeAgentId: string
}): FeatureAgent | undefined =>
  props.agents.find((candidate) => candidate.id === props.activeAgentId) ??
  props.agents[0]

const syncLegacy = (props: {
  state: FeatureState
  agents: FeatureAgent[]
  activeAgentId: string
}): FeatureState => {
  const active = activeAgent({ agents: props.agents, activeAgentId: props.activeAgentId })
  return {
    ...props.state,
    featureAgents: props.agents,
    activeFeatureAgentId:
      active?.id ?? nextAgentId({ agents: props.state.featureAgents ?? [] }),
    featureAgentThreadId: active?.threadId,
    featureAgentModel: active?.modelId ?? '',
    featureAgentDshSessionId: active?.dshSessionId,
    featureAgentMessages: active?.messages ?? [],
  }
}

/**
 * Feature agents are bound to the built-in Agent Center type. A stored type
 * id only keeps that binding explicit; a custom id can never rebind a feature
 * conversation, so existing state stays readable without being rewritten.
 */
export function resolveFeatureAgentTypeId(props: { agent: FeatureAgent }): string {
  const stored = props.agent.typeId?.trim()
  return stored === FEATURE_AGENT_TYPE_ID ? stored : FEATURE_AGENT_TYPE_ID
}

const toSummary = (props: { agent: FeatureAgent }): FeatureAgentSummary => ({
  id: props.agent.id,
  name: props.agent.name,
  goal: props.agent.goal,
  reasoningEffort: props.agent.reasoningEffort,
  modelId: props.agent.modelId,
  typeId: resolveFeatureAgentTypeId({ agent: props.agent }),
  startedAt: props.agent.startedAt,
  threadId: props.agent.threadId,
  lastActivityAt: props.agent.lastActivityAt,
  lastAgentActivityAt: props.agent.lastAgentActivityAt,
  lastReadAt: props.agent.lastReadAt,
  pinnedAt: props.agent.pinnedAt,
  archivedAt: props.agent.archivedAt,
  workingSince: props.agent.workingSince,
  worktreeBranch: props.agent.worktreeBranch,
  lastError: props.agent.lastError,
  createdAt: props.agent.createdAt,
})

export const featureAgentStarted = (props: { agent: FeatureAgent }): boolean =>
  Boolean(
    props.agent.startedAt ||
    props.agent.dshSessionId ||
    (props.agent.messages?.length ?? 0) > 0,
  )

export const toView = (props: FeatureAgentsState): FeatureAgentsView => ({
  agents: props.agents.map((agent) => toSummary({ agent })),
  activeAgentId: props.activeAgentId,
})

export const mutateAgents = async (props: {
  activitySession?: DevelopmentSession
  activityMessages?: { agentId: string; messages: FeatureAgentMessage[] }
  root: string
  featureId: string
  mutate: (current: FeatureAgentsState) => FeatureAgentsState
}): Promise<FeatureAgentsView> => {
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  const result = await mutateFeatureState({
    activityRoot: props.root,
    activitySession: props.activitySession,
    activityMessages: props.activityMessages,
    featureId: props.featureId,
    stateFile: bundle.stateFile,
    mutate: async (state) => {
      const next = props.mutate(readFeatureAgents({ state }))
      const active = activeAgent(next)
      return {
        state: syncLegacy({
          state,
          agents: next.agents,
          activeAgentId: active?.id ?? '',
        }),
        result: { agents: next.agents, activeAgentId: active?.id ?? '' },
      }
    },
  })
  return toView(result.result)
}

export const nextAgentId = (props: { agents: FeatureAgent[] }): string => {
  const ids = new Set(props.agents.map((agent) => agent.id))
  let id = `agent-${randomUUID().slice(0, 8)}`
  while (ids.has(id)) id = `agent-${randomUUID().slice(0, 8)}`
  return id
}
