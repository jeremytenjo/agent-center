import { mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import {
  getAgentConversation,
  setAgentConversationSubject,
} from '../../../../core/agents/agentConversations/agentConversations'
import {
  scheduledAgentIdSchema,
  scheduledAgentStateFileSchema,
} from '../../../../schemas/scheduledAgent.schema'
import { setScheduledAgentPaused } from '../scheduledAgentActions/scheduledAgentActions'
import {
  legacyScheduledAgentFiles,
  scheduledAgentStateFile,
} from '../scheduledAgentPaths/scheduledAgentPaths'

const exists = (path: string) =>
  stat(path)
    .then(() => true)
    .catch(() => false)

/**
 * Converts a project's legacy `.agent-center/` Scheduled agent files: a local
 * pause becomes `"paused": true` in the agent's committed schedule.json, run
 * history moves to the project's app data folder, and each setup link becomes
 * the setup conversation's subject. Run after conversations moved to app data.
 */
export async function convertLegacyScheduledAgents(props: {
  root: string
}): Promise<{ converted: boolean }> {
  const legacy = legacyScheduledAgentFiles(props)
  let converted = false
  const text = await readFile(legacy.state, 'utf8').catch(() => null)
  if (text !== null) {
    const parsed = scheduledAgentStateFileSchema.safeParse(JSON.parse(text))
    if (parsed.success) {
      for (const [id, record] of Object.entries(parsed.data.agents))
        if (record.paused)
          await setScheduledAgentPaused({ root: props.root, id, paused: true }).catch(
            () => undefined,
          )
      const { file } = scheduledAgentStateFile(props)
      if (!(await exists(file))) {
        await mkdir(dirname(file), { recursive: true, mode: 0o700 })
        await rename(legacy.state, file)
      }
    }
    await rm(legacy.state, { force: true })
    converted = true
  }
  const links = await readdir(legacy.setupLinks).catch(() => [] as string[])
  for (const name of links.filter((item) => item.endsWith('.txt'))) {
    const agentId = scheduledAgentIdSchema.safeParse(
      (await readFile(join(legacy.setupLinks, name), 'utf8').catch(() => '')).trim(),
    )
    const id = name.slice(0, -4)
    const conversation = await getAgentConversation({ root: props.root, id }).catch(
      () => null,
    )
    if (agentId.success && conversation && !conversation.subject)
      await setAgentConversationSubject({
        root: props.root,
        id,
        subject: { kind: 'scheduled', agentId: agentId.data, purpose: 'setup' },
      })
  }
  if (links.length || (await exists(legacy.setupLinks))) {
    await rm(legacy.setupLinks, { recursive: true, force: true })
    converted = true
  }
  return { converted }
}
