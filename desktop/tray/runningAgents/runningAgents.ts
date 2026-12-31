import { readFileSync } from 'node:fs'
import path from 'node:path'

import {
  hasComputerUseMarkers,
  readComputerUseMarker,
} from '../../../src/core/agents/computerUseMarkers/computerUseMarkers'
import { projectDataDirectory } from '../../../src/core/storage/projectDataDirectory/projectDataDirectory'
import {
  readRunningJournals,
  type RunningJournal,
} from '../../runningJournals/runningJournals'

/** A running agent as the menu bar shows it. */
export type RunningAgent = {
  /** The project's name, or Personal Assistant for global conversations. */
  project: string
  /** The project's (or global workspace's) root. */
  root: string
  title: string
  computerUse: boolean
}

const readJson = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}

/** A conversation's title, or a feature agent's name, from the project's data folder. */
function agentTitle(props: { root: string; journal: RunningJournal }): string {
  const data = projectDataDirectory({ root: props.root })
  const { featureId, agentId } = props.journal
  if (featureId === '@conversation') {
    const conversation = readJson(path.join(data, 'conversations', `${agentId}.json`)) as
      | { title?: unknown }
      | undefined
    return typeof conversation?.title === 'string' && conversation.title.trim()
      ? conversation.title
      : 'Conversation'
  }
  const state = readJson(path.join(data, 'features', featureId, 'agents.json')) as
    | { featureAgents?: { id?: unknown; name?: unknown }[] }
    | undefined
  const agent = state?.featureAgents?.find((entry) => entry.id === agentId)
  return typeof agent?.name === 'string' && agent.name.trim()
    ? `${agent.name} · ${featureId}`
    : `Feature agent · ${featureId}`
}

/**
 * The agents running in the given projects (and the Personal Assistant's
 * global workspace), each marked when it has used computer use this run.
 */
export function readRunningAgents(props: { roots: { name: string; path: string }[] }): {
  agents: RunningAgent[]
} {
  const seen = new Set<string>()
  const agents = props.roots.flatMap((root) => {
    const key = path.resolve(root.path)
    if (seen.has(key)) return []
    seen.add(key)
    return readRunningJournals({ root: root.path }).journals.map((journal) => {
      const marker = readComputerUseMarker({ root: root.path, agentId: journal.agentId })
      return {
        project: root.name,
        root: root.path,
        title: agentTitle({ root: root.path, journal }),
        // A mark left by an earlier run of this agent does not count.
        computerUse: Boolean(
          marker && Date.parse(marker.at) >= Date.parse(journal.startedAt),
        ),
      }
    })
  })
  return {
    agents: agents.sort(
      (left, right) =>
        Number(right.computerUse) - Number(left.computerUse) ||
        left.project.localeCompare(right.project),
    ),
  }
}

/** Whether any running agent is using computer use; reads journals only where marks exist. */
export function anyComputerUse(props: {
  roots: { name: string; path: string }[]
}): boolean {
  const marked = props.roots.filter((root) => hasComputerUseMarkers({ root: root.path }))
  return (
    marked.length > 0 &&
    readRunningAgents({ roots: marked }).agents.some((agent) => agent.computerUse)
  )
}
