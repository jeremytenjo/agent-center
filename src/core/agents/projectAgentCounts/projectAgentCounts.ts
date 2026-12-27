import { realpath } from 'node:fs/promises'

import { createAgentConversationSummaryReader } from '../agentConversations/agentConversations'
import { readFeatureAgents } from '../featureAgents/featureAgentStore/featureAgentStore'
import { discoverFeatures } from '../../features/discoverFeatures/discoverFeatures'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'

export type ProjectAgentCounts = {
  runningCount: number
  unreadCount: number
}

/**
 * Counts active running agents and unread agent responses across a project's
 * regular conversations and feature agents. When `supervisorAlive` is false,
 * stale `workingSince` timestamps on disk are not counted as running.
 */
export async function readProjectAgentCounts(props: {
  root: string
  supervisorAlive?: boolean
}): Promise<ProjectAgentCounts> {
  const root = await realpath(props.root).catch(() => props.root)
  const allowRunning = props.supervisorAlive !== false
  let runningCount = 0
  let unreadCount = 0

  const reader = createAgentConversationSummaryReader({ root })
  const { summaries } = await reader.list().catch(() => ({ summaries: [] }))
  for (const summary of summaries) {
    if (summary.archivedAt) continue
    if (summary.workingSince && allowRunning) runningCount++
    else if (!summary.workingSince && summary.unread) unreadCount++
  }

  const discovered = await discoverFeatures({ root }).catch(() => ({ features: [] }))
  await Promise.all(
    discovered.features.map(async (feature) => {
      try {
        const bundle = await loadFeatureBundle({ root, featureId: feature.id })
        const goal =
          bundle.feature.discovery.desiredOutcome?.trim() ||
          bundle.feature.description?.trim()
        const { agents } = readFeatureAgents({
          state: bundle.state,
          ...(goal ? { legacyGoal: { name: bundle.feature.title, goal } } : {}),
        })
        for (const agent of agents) {
          if (agent.archivedAt) continue
          if (agent.workingSince && allowRunning) runningCount++
          else if (
            !agent.workingSince &&
            agent.lastAgentActivityAt &&
            (!agent.lastReadAt || agent.lastAgentActivityAt > agent.lastReadAt)
          )
            unreadCount++
        }
      } catch {
        // One unreadable feature must not block counts for the rest of the project.
      }
    }),
  )

  return { runningCount, unreadCount }
}
