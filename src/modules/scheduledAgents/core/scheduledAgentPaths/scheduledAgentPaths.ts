import { realpath } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

import { readProjectConfig } from '../../../../core/repositories/projectConfig/projectConfig'
import { projectDataDirectory } from '../../../../core/storage/projectDataDirectory/projectDataDirectory'

/** The tracked folder of a project's Scheduled agents, beside agent-center.config.ts. */
export const SCHEDULED_AGENTS_FOLDER_NAME = 'scheduled-agents'

/**
 * Where the project keeps its Scheduled agents in git: next to
 * agent-center.config.ts, wherever the project keeps it, or at the root
 * without a config. `relative` is the project-relative POSIX path.
 */
export async function resolveScheduledAgentsDirectory(props: { root: string }): Promise<{
  absolute: string
  relative: string
}> {
  const root = await realpath(props.root).catch(() => resolve(props.root))
  const config = await readProjectConfig({ root })
  const directory = config.file ? dirname(config.file) : '.'
  const relative =
    directory === '.'
      ? SCHEDULED_AGENTS_FOLDER_NAME
      : `${directory}/${SCHEDULED_AGENTS_FOLDER_NAME}`
  return { absolute: join(root, relative), relative }
}

/** A Scheduled agent's tracked folder, named by the agent: TASK.md and schedule.json. */
export async function scheduledAgentFolder(props: {
  root: string
  id: string
}): Promise<{ folder: string; relative: string }> {
  const { absolute, relative } = await resolveScheduledAgentsDirectory(props)
  return { folder: join(absolute, props.id), relative: `${relative}/${props.id}` }
}

/** A Scheduled agent's local folder for memory.md, which runs keep out of git. */
export function scheduledAgentMemoryFolder(props: { root: string; id: string }): {
  folder: string
} {
  return {
    folder: join(
      projectDataDirectory({ root: props.root }),
      'scheduled-agents',
      props.id,
    ),
  }
}

/** What Agent Center keeps on this Mac about the project's Scheduled agents and their runs. */
export function scheduledAgentStateFile(props: { root: string }): { file: string } {
  return {
    file: join(projectDataDirectory({ root: props.root }), 'scheduled-agents.json'),
  }
}

/** The legacy local files the settings migration converts. */
export function legacyScheduledAgentFiles(props: { root: string }): {
  state: string
  setupLinks: string
} {
  return {
    state: join(props.root, '.agent-center', 'scheduled-agents.json'),
    setupLinks: join(props.root, '.agent-center', 'scheduled-agent-setups'),
  }
}
