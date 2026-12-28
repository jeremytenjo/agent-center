import { posix } from 'node:path'

import {
  listAgentConversations,
  setAgentConversationSubject,
} from '../../../../core/agents/agentConversations/agentConversations'
import type { AgentConversation } from '../../../../schemas/agentType.schema'
import { scheduledAgentIdSchema } from '../../../../schemas/scheduledAgent.schema'
import { resolveScheduledAgentsDirectory } from '../scheduledAgentPaths/scheduledAgentPaths'
import { SCHEDULED_AGENT_TYPE_ID } from '../scheduledAgentType/scheduledAgentType'

/** Change kinds the runtimes report for a file the turn created. */
const createdKinds = new Set(['a', 'add', 'added', 'create', 'created', 'new'])

/** The Scheduled agents whose tracked folder a conversation's turns created. */
function createdAgentIds(props: {
  conversation: AgentConversation
  folder: string
}): string[] {
  const prefix = `${props.folder.replace(/\/+$/, '')}/`
  return props.conversation.messages.flatMap((message) =>
    (message.changes ?? []).flatMap((change) => {
      if (!createdKinds.has((change.kind ?? '').toLowerCase())) return []
      if (!change.path.startsWith(prefix)) return []
      const [name, file] = change.path.slice(prefix.length).split('/')
      if (!file || !['TASK.md', 'schedule.json'].includes(posix.basename(file))) return []
      const id = scheduledAgentIdSchema.safeParse(name)
      return id.success ? [id.data] : []
    }),
  )
}

/**
 * The Scheduled agent a setup conversation made. Its subject names the agent,
 * as a run's does: the first time Agent Center looks after the setup created
 * the agent's tracked folder, the conversation takes that agent as its
 * subject, unless another setup conversation already has it.
 */
export async function readScheduledAgentSetupLink(props: {
  root: string
  conversationId: string
}): Promise<{ agentId: string | null }> {
  const { conversations } = await listAgentConversations({ root: props.root })
  const conversation = conversations.find((item) => item.id === props.conversationId)
  if (!conversation || conversation.typeId !== SCHEDULED_AGENT_TYPE_ID)
    return { agentId: null }
  if (conversation.subject?.kind === 'scheduled')
    return { agentId: conversation.subject.agentId }
  if (conversation.subject) return { agentId: null }
  const { relative } = await resolveScheduledAgentsDirectory(props)
  const claimed = new Set(
    conversations.flatMap((item) =>
      item.subject?.kind === 'scheduled' && item.subject.purpose === 'setup'
        ? [item.subject.agentId]
        : [],
    ),
  )
  const agentId = createdAgentIds({ conversation, folder: relative }).find(
    (id) => !claimed.has(id),
  )
  if (!agentId) return { agentId: null }
  await setAgentConversationSubject({
    root: props.root,
    id: conversation.id,
    subject: { kind: 'scheduled', agentId, purpose: 'setup' },
  })
  return { agentId }
}
