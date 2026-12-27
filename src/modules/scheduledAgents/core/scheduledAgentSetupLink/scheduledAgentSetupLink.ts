import { readFile } from 'node:fs/promises'

import { scheduledAgentIdSchema } from '../../../../schemas/scheduledAgent.schema'
import { scheduledAgentSetupLinkFile } from '../scheduledAgentPaths/scheduledAgentPaths'

/**
 * The Scheduled agent a setup conversation made, from the name it wrote to its
 * local link file, or null before it has written a valid one.
 */
export async function readScheduledAgentSetupLink(props: {
  root: string
  conversationId: string
}): Promise<{ agentId: string | null }> {
  const text = await readFile(scheduledAgentSetupLinkFile(props).file, 'utf8').catch(
    () => null,
  )
  const parsed = scheduledAgentIdSchema.safeParse(text?.trim() ?? '')
  return { agentId: parsed.success ? parsed.data : null }
}
