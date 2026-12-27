import {
  scheduledAgentFolder,
  scheduledAgentMemoryFolder,
  resolveScheduledAgentsDirectory,
  scheduledAgentSetupLinkFile,
} from '../scheduledAgentPaths/scheduledAgentPaths'
import { readScheduledAgentSetupLink } from '../scheduledAgentSetupLink/scheduledAgentSetupLink'
import { SCHEDULED_AGENT_TYPE_ID } from '../scheduledAgentType/scheduledAgentType'

/** Where one agent's files go: the tracked folder and the local memory folder. */
async function foldersOf(props: { root: string; id: string }): Promise<string> {
  const { folder, relative } = await scheduledAgentFolder(props)
  const memory = scheduledAgentMemoryFolder(props).folder
  return `Its tracked folder is \`${relative}\` (${folder}); its local memory folder is ${memory}.`
}

/**
 * The time zone schedules fire in: the Mac's own, which the scheduler uses
 * when it reads a cron. Told to setup so the agent never writes UTC times.
 */
export function scheduleTimeZoneNote(props: { now?: Date } = {}): { note: string } {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const offset =
    new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' })
      .formatToParts(props.now ?? new Date())
      .find((part) => part.type === 'timeZoneName')?.value ?? ''
  return {
    note: `Schedules run in this Mac's time zone, ${zone}${offset ? ` (${offset} now)` : ''}: write \`cron\` in that local time, never UTC, and say the time in \`title\` as the person would.`,
  }
}

/**
 * The part of a Scheduled conversation's instructions that names its folders:
 * a run's agent, or for setup where to create one and the link file that ties
 * this conversation to it.
 */
export async function scheduledAgentGuidance(props: {
  root: string
  typeId: string
  conversationId?: string
  subject?: { kind: string; agentId?: string }
}): Promise<{ guidance: string | undefined }> {
  if (props.subject?.kind === 'scheduled' && props.subject.agentId)
    return {
      guidance: `This conversation is a scheduled run of the Scheduled agent \`${props.subject.agentId}\`. ${await foldersOf({ root: props.root, id: props.subject.agentId })}`,
    }
  if (props.typeId !== SCHEDULED_AGENT_TYPE_ID || !props.conversationId || props.subject)
    return { guidance: undefined }
  const { agentId } = await readScheduledAgentSetupLink({
    root: props.root,
    conversationId: props.conversationId,
  })
  if (agentId)
    return {
      guidance: `This conversation set up the Scheduled agent \`${agentId}\`. ${await foldersOf({ root: props.root, id: agentId })} ${scheduleTimeZoneNote().note}`,
    }
  const { relative, absolute } = await resolveScheduledAgentsDirectory(props)
  const { file } = scheduledAgentSetupLinkFile({
    root: props.root,
    conversationId: props.conversationId,
  })
  return {
    guidance: `This conversation sets up a new Scheduled agent. Create its tracked folder at \`${relative}/<name>/\` (${absolute}/<name>), and once you have chosen the name write just that name to ${file} so Agent Center shows its schedule in this chat. ${scheduleTimeZoneNote().note}`,
  }
}
