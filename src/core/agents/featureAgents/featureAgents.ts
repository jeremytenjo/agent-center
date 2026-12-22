import { permanentlyDeleteActivityContext } from '../../activity/activityQueue/activityQueue'
import type { DevelopmentSession } from '../../../schemas/activity.schema'
import { randomUUID } from 'node:crypto'

import { ERROR_CODES, AgentCenterError } from '../../errors/AgentCenterError'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'
import { agentNameFromGoal } from '../../../modules/conversations/core/agentName/agentName'
import {
  connectedModelChoice,
  listAgentModelSettings,
  readAgentModelSettings,
} from '../agentModelSettings/agentModelSettings'
import { followDefaultModelId } from '../../../modules/providers/core/agentModels/agentModels'
import { FEATURE_AGENT_TYPE_ID } from '../../../schemas/agentType.schema'
import type {
  FeatureAgent,
  FeatureAgentMessage,
  FeatureState,
} from '../../../schemas/state.schema'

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

type FeatureAgentsState = {
  agents: FeatureAgent[]
  activeAgentId: string
  placeholder?: boolean
}

const messageLimit = 200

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

const toView = (props: FeatureAgentsState): FeatureAgentsView => ({
  agents: props.agents.map((agent) => toSummary({ agent })),
  activeAgentId: props.activeAgentId,
})

const mutateAgents = async (props: {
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

const nextAgentId = (props: { agents: FeatureAgent[] }): string => {
  const ids = new Set(props.agents.map((agent) => agent.id))
  let id = `agent-${randomUUID().slice(0, 8)}`
  while (ids.has(id)) id = `agent-${randomUUID().slice(0, 8)}`
  return id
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

export async function setFeatureAgentWorktree(props: {
  root: string
  featureId: string
  agentId: string
  worktreeBranch: string
}): Promise<FeatureAgentsView> {
  const branch = props.worktreeBranch.trim()
  if (!branch) throw new Error('Give the worktree a branch.')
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
            ? { ...agent, worktreeBranch: branch, worktreePrunedAt: undefined }
            : agent,
        ),
      }
    },
  })
}

/**
 * Records that a merged feature's agent workspace was cleaned up. The agent keeps
 * running at the repository root and no worktree is recreated for it.
 */
export async function markFeatureAgentWorktreePruned(props: {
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
      return {
        ...current,
        agents: current.agents.map((agent) =>
          agent.id === props.agentId
            ? {
                ...agent,
                worktreeBranch: undefined,
                worktreePrunedAt: new Date().toISOString(),
              }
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

export async function setFeatureAgentEffort(props: {
  root: string
  featureId: string
  agentId: string
  effort: string
}): Promise<FeatureAgentsView> {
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
            ? { ...agent, reasoningEffort: props.effort }
            : agent,
        ),
      }
    },
  })
}

export async function setFeatureAgentModel(props: {
  root: string
  featureId: string
  agentId: string
  modelId: string
}): Promise<FeatureAgentsView> {
  return mutateAgents({
    root: props.root,
    featureId: props.featureId,
    mutate: (current) => {
      const agent = current.agents.find((candidate) => candidate.id === props.agentId)
      if (!agent) throw new Error('The selected agent no longer exists.')
      return {
        ...current,
        agents: current.agents.map((candidate) =>
          candidate.id === props.agentId
            ? { ...candidate, modelId: props.modelId }
            : candidate,
        ),
      }
    },
  })
}

export async function handoffFeatureAgentModel(props: {
  root: string
  featureId: string
  agentId: string
  modelId: string
  messages: FeatureAgentMessage[]
}): Promise<FeatureAgentsView> {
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
            ? {
                ...agent,
                modelId: props.modelId,
                messages: props.messages.slice(-messageLimit),
                threadId: undefined,
                dshSessionId: undefined,
              }
            : agent,
        ),
      }
    },
  })
}

export async function noteFeatureAgentActivity(props: {
  activitySession?: DevelopmentSession
  root: string
  featureId: string
  agentId: string
  role: 'user' | 'agent' | 'error'
  text?: string
  searchText?: boolean
}): Promise<FeatureAgentsView> {
  const now = new Date().toISOString()
  return mutateAgents({
    activitySession: props.activitySession,
    root: props.root,
    featureId: props.featureId,
    mutate: (current) => {
      if (!current.agents.some((agent) => agent.id === props.agentId))
        throw new Error('The selected agent no longer exists.')
      return {
        ...current,
        agents: current.agents.map((agent) => {
          if (agent.id !== props.agentId) return agent
          const entry =
            props.searchText && props.text?.trim()
              ? {
                  id: randomUUID(),
                  role: props.role,
                  text: props.text.slice(0, 40_000),
                  createdAt: now,
                }
              : null
          return {
            ...agent,
            lastActivityAt: now,
            ...(props.role === 'user' ? {} : { lastAgentActivityAt: now }),
            ...(props.role === 'error' && props.text
              ? { lastError: props.text.slice(0, 4000) }
              : props.role === 'agent'
                ? { lastError: undefined }
                : {}),
            ...(props.role === 'user'
              ? { workingSince: now }
              : { workingSince: undefined }),
            ...(entry
              ? {
                  searchMessages: [...(agent.searchMessages ?? []), entry].slice(
                    -messageLimit,
                  ),
                }
              : {}),
          }
        }),
      }
    },
  })
}

export async function markFeatureAgentRead(props: {
  root: string
  featureId: string
  agentId: string
}): Promise<FeatureAgentsView> {
  const now = new Date().toISOString()
  return mutateAgents({
    root: props.root,
    featureId: props.featureId,
    mutate: (current) => {
      if (!current.agents.some((agent) => agent.id === props.agentId))
        throw new Error('The selected agent no longer exists.')
      return {
        ...current,
        agents: current.agents.map((agent) =>
          agent.id === props.agentId ? { ...agent, lastReadAt: now } : agent,
        ),
      }
    },
  })
}

export async function markFeatureAgentUnread(props: {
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
      return {
        ...current,
        agents: current.agents.map((agent) =>
          agent.id === props.agentId ? { ...agent, lastReadAt: undefined } : agent,
        ),
      }
    },
  })
}

export async function setFeatureAgentPinned(props: {
  root: string
  featureId: string
  agentId: string
  pinned: boolean
}): Promise<FeatureAgentsView> {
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
            ? { ...agent, pinnedAt: props.pinned ? new Date().toISOString() : undefined }
            : agent,
        ),
      }
    },
  })
}

export async function setFeatureAgentArchived(props: {
  root: string
  featureId: string
  agentId: string
  archived: boolean
}): Promise<FeatureAgentsView> {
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
            ? {
                ...agent,
                archivedAt: props.archived ? new Date().toISOString() : undefined,
              }
            : agent,
        ),
      }
    },
  })
}

export async function markFeatureAgentStarted(props: {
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
      return {
        ...current,
        agents: current.agents.map((agent) =>
          agent.id === props.agentId && !agent.startedAt
            ? { ...agent, startedAt: new Date().toISOString() }
            : agent,
        ),
      }
    },
  })
}

export async function setFeatureAgentThread(props: {
  root: string
  featureId: string
  agentId: string
  threadId: string
}): Promise<FeatureAgentsView> {
  return mutateAgents({
    root: props.root,
    featureId: props.featureId,
    mutate: (current) => {
      if (!current.agents.some((agent) => agent.id === props.agentId))
        throw new Error('The selected agent no longer exists.')
      return {
        ...current,
        agents: current.agents.map((agent) =>
          agent.id === props.agentId ? { ...agent, threadId: props.threadId } : agent,
        ),
      }
    },
  })
}

export async function setFeatureAgentDshSession(props: {
  root: string
  featureId: string
  agentId: string
  sessionId?: string
}): Promise<FeatureAgentsView> {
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
            ? { ...agent, dshSessionId: props.sessionId }
            : agent,
        ),
      }
    },
  })
}

export async function appendFeatureAgentMessages(props: {
  activitySession?: DevelopmentSession
  root: string
  featureId: string
  agentId: string
  messages: {
    role: FeatureAgentMessage['role']
    text: string
    answers?: FeatureAgentMessage['answers']
  }[]
}): Promise<FeatureAgentsView> {
  if (props.messages.length === 0)
    return listFeatureAgents({ root: props.root, featureId: props.featureId })
  const added = props.messages.map((message) => ({
    id: randomUUID(),
    role: message.role,
    text: message.text.slice(0, 40_000),
    ...(message.answers?.length ? { answers: message.answers } : {}),
    createdAt: new Date().toISOString(),
  }))
  return mutateAgents({
    activityMessages: { agentId: props.agentId, messages: added },
    activitySession: props.activitySession,
    root: props.root,
    featureId: props.featureId,
    mutate: (current) => {
      if (!current.agents.some((agent) => agent.id === props.agentId))
        throw new Error('The selected agent no longer exists.')
      return {
        ...current,
        agents: current.agents.map((agent) => {
          if (agent.id !== props.agentId) return agent
          return {
            ...agent,
            messages: [...(agent.messages ?? []), ...added].slice(-messageLimit),
          }
        }),
      }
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
