import type { DevelopmentSession } from '../../../../schemas/activity.schema'
import { mutateAgents, messageLimit } from '../featureAgentStore/featureAgentStore'
import { randomUUID } from 'node:crypto'
import type { FeatureAgentMessage } from '../../../../schemas/state.schema'
import { type FeatureAgentsView, listFeatureAgents } from '../featureAgents'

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
