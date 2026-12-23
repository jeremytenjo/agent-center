import type { DevelopmentSession } from '../../../../schemas/activity.schema'
import {
  type AgentConversationMessageRole,
  type AgentConversationMessage,
  type AgentConversation,
  conversationChangeDiffLimit,
  agentConversationSchema,
} from '../../../../schemas/agentType.schema'
import {
  readConversation,
  messageLimit,
  writeConversationFile,
} from '../agentConversationStore/agentConversationStore'
import { randomUUID } from 'node:crypto'
import { queueActivity } from '../../../activity/activityQueue/activityQueue'
import {
  projectConversationActivity,
  validateProjectedActivity,
  associateActivitySession,
} from '../../../activity/activityProjection/activityProjection'

export async function appendAgentConversationMessages(props: {
  root: string
  id: string
  activitySession?: DevelopmentSession
  messages: {
    role: AgentConversationMessageRole
    text: string
    attachments?: { id: string; name: string }[]
    ctas?: AgentConversationMessage['ctas']
    answers?: AgentConversationMessage['answers']
    changes?: { path: string; kind?: string; diff?: string }[]
    handoff?: AgentConversationMessage['handoff']
  }[]
}): Promise<AgentConversation> {
  if (props.messages.length === 0) {
    return readConversation({ root: props.root, id: props.id })
  }
  const existing = await readConversation({ root: props.root, id: props.id })
  const now = new Date().toISOString()
  const added: AgentConversationMessage[] = props.messages.map((message) => ({
    id: randomUUID(),
    role: message.role,
    text: message.text.slice(0, 40_000),
    ...(message.attachments?.length ? { attachments: message.attachments } : {}),
    ...(message.ctas?.length ? { ctas: message.ctas } : {}),
    ...(message.answers?.length ? { answers: message.answers } : {}),
    ...(message.handoff ? { handoff: message.handoff } : {}),
    ...(message.changes?.length
      ? {
          changes: message.changes.slice(0, 50).map((change) => ({
            path: change.path,
            ...(change.kind ? { kind: change.kind } : {}),
            ...(change.diff
              ? { diff: change.diff.slice(0, conversationChangeDiffLimit) }
              : {}),
          })),
        }
      : {}),
    createdAt: now,
  }))
  const last = added[added.length - 1]
  const combined = [...existing.messages, ...added]
  const evicted = existing.messages.slice(0, Math.max(0, combined.length - messageLimit))
  const conversation = agentConversationSchema.parse({
    ...existing,
    messages: combined.slice(-messageLimit),
    updatedAt: now,
    lastActivityAt: now,
    // An answer to the agent's questions lands mid-turn: the turn keeps its start.
    // A new message also un-settles the conversation so it returns to the active list.
    ...(last.role === 'user' && !last.answers
      ? {
          workingSince: now,
          lastError: undefined,
          unread: undefined,
          archivedAt: undefined,
        }
      : {}),
    ...(last.role === 'agent'
      ? { workingSince: undefined, lastError: undefined, unread: true }
      : {}),
    ...(last.role === 'error'
      ? { workingSince: undefined, lastError: last.text.slice(0, 4_000), unread: true }
      : {}),
  })
  if (evicted.length)
    await queueActivity({
      root: props.root,
      projectBatch: () => {
        const projection = projectConversationActivity({
          conversation: { ...existing, messages: evicted },
          previous: { ...existing, messages: [] },
          sourceTruncated: true,
        })
        return { ...validateProjectedActivity(projection), origin: 'historical' }
      },
    }).captured
  await writeConversationFile({ root: props.root, conversation })
  await queueActivity({
    root: props.root,
    projectBatch: () => {
      const projection = validateProjectedActivity(
        projectConversationActivity({
          conversation: { ...conversation, messages: combined },
          previous: existing,
          sourceTruncated: combined.length > messageLimit,
        }),
      )
      return associateActivitySession({ ...projection, session: props.activitySession })
    },
  }).captured
  return conversation
}

export async function updateAgentConversationMessageCtas(props: {
  root: string
  id: string
  messageId: string
  ctas: NonNullable<AgentConversationMessage['ctas']>
}): Promise<AgentConversation> {
  const existing = await readConversation({ root: props.root, id: props.id })
  if (!existing.messages.some((message) => message.id === props.messageId))
    return existing
  const conversation = agentConversationSchema.parse({
    ...existing,
    messages: existing.messages.map((message) =>
      message.id === props.messageId ? { ...message, ctas: props.ctas } : message,
    ),
    updatedAt: new Date().toISOString(),
  })
  await writeConversationFile({ root: props.root, conversation })
  return conversation
}
