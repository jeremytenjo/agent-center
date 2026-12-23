import { mutateAgents, messageLimit } from '../featureAgentStore/featureAgentStore'
import type { FeatureAgentMessage } from '../../../../schemas/state.schema'
import type { FeatureAgentsView } from '../featureAgents'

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
