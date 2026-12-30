import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { scheduledAgentFolder } from '../scheduledAgentPaths/scheduledAgentPaths'

/** What each run of a Scheduled agent does: its tracked TASK.md, or null without one. */
export async function readScheduledAgentTask(props: {
  root: string
  id: string
}): Promise<{ task: string | null }> {
  const { folder } = await scheduledAgentFolder(props)
  const task = await readFile(join(folder, 'TASK.md'), 'utf8').catch(() => null)
  return { task }
}
