import {
  scheduledAgentFolder,
  scheduledAgentMemoryFolder,
  resolveScheduledAgentsDirectory,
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
 * Every Scheduled conversation may change any of the project's Scheduled
 * agents when the person asks, so a settled setup chat is never the only way
 * to edit a prompt or schedule.
 */
async function editAnyAgentNote(props: { root: string }): Promise<string> {
  const { relative, absolute } = await resolveScheduledAgentsDirectory(props)
  return `All of this project's Scheduled agents live in \`${relative}/<name>/\` (${absolute}/<name>). When the person asks in this chat, you may change any of them, this one or another, even during a run: edit its TASK.md or schedule.json, read schedule.json back to check it parses, and commit only that agent's folder (for example "chore(scheduled): update <name>"). Don't edit them unless the person asks.`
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
 * a run's agent, or for setup where to create one.
 */
export async function scheduledAgentGuidance(props: {
  root: string
  typeId: string
  conversationId?: string
  subject?: { kind: string; agentId?: string; purpose?: string }
}): Promise<{ guidance: string | undefined }> {
  const { subject } = props
  if (subject?.kind === 'scheduled' && subject.agentId && subject.purpose !== 'setup')
    return {
      guidance: `This conversation is a scheduled run of the Scheduled agent \`${subject.agentId}\`. ${await foldersOf({ root: props.root, id: subject.agentId })} ${await editAnyAgentNote(props)} ${scheduleTimeZoneNote().note}`,
    }
  if (
    props.typeId !== SCHEDULED_AGENT_TYPE_ID ||
    !props.conversationId ||
    (props.subject && subject?.kind !== 'scheduled')
  )
    return { guidance: undefined }
  const { agentId } = await readScheduledAgentSetupLink({
    root: props.root,
    conversationId: props.conversationId,
  })
  if (agentId)
    return {
      guidance: `This conversation set up the Scheduled agent \`${agentId}\`. ${await foldersOf({ root: props.root, id: agentId })} ${await editAnyAgentNote(props)} ${scheduleTimeZoneNote().note}`,
    }
  const { relative, absolute } = await resolveScheduledAgentsDirectory(props)
  return {
    guidance: `This conversation sets up a new Scheduled agent. Create its tracked folder at \`${relative}/<name>/\` (${absolute}/<name>) with its TASK.md and schedule.json; Agent Center links this chat to the agent whose folder it creates and shows its schedule here. To pause it on every Mac, set \`"paused": true\` in schedule.json. When the person asks instead to change an existing Scheduled agent, edit that agent's TASK.md or schedule.json in its folder there and commit only that folder. ${scheduleTimeZoneNote().note}`,
  }
}
