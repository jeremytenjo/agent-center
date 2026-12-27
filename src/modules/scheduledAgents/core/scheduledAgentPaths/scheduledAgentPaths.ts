import { join } from 'node:path'

import { SCHEDULED_AGENT_TYPE_ID } from '../scheduledAgentType/scheduledAgentType'

/** A Scheduled agent's folder, named by its setup conversation id: TASK.md, memory.md, schedule.json. */
export function scheduledAgentFolder(props: { root: string; id: string }): {
  folder: string
} {
  return { folder: join(props.root, '.agent-center', 'scheduled-agents', props.id) }
}

/** What Agent Center keeps about the project's Scheduled agents and their runs. */
export function scheduledAgentStateFile(props: { root: string }): { file: string } {
  return { file: join(props.root, '.agent-center', 'scheduled-agents.json') }
}

/** The part of a Scheduled conversation's instructions that names its folder. */
export function scheduledAgentGuidance(props: {
  root: string
  typeId: string
  conversationId?: string
  subject?: { kind: string; agentId?: string }
}): { guidance: string | undefined } {
  if (props.subject?.kind === 'scheduled' && props.subject.agentId)
    return {
      guidance: `This conversation is a scheduled run. Your folder is ${scheduledAgentFolder({ root: props.root, id: props.subject.agentId }).folder}.`,
    }
  if (props.typeId !== SCHEDULED_AGENT_TYPE_ID || !props.conversationId || props.subject)
    return { guidance: undefined }
  return {
    guidance: `This conversation sets up a Scheduled agent. Your folder is ${scheduledAgentFolder({ root: props.root, id: props.conversationId }).folder}.`,
  }
}
