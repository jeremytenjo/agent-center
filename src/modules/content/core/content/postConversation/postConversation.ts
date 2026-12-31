import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import {
  createAgentConversation,
  listAgentConversations,
  setAgentConversationSubject,
  type AgentConversationSummary,
} from '../../../../../core/agents/agentConversations/agentConversations'
import { summarizeAgentConversation } from '../../../../../core/agents/agentConversations/agentConversationGroups/agentConversationGroups'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import {
  CONTENT_AGENT_TYPE_ID,
  type AgentConversation,
} from '../../../../../schemas/agentType.schema'
import { postIdsAtPaths } from '../contentIndex/contentIndex'

/**
 * The id of the conversation Content Studio starts for a post, derived from its
 * content id on the server, so starting it again finds the same conversation
 * and the post file never records a local conversation id.
 */
export function postConversationId(props: { contentId: string }): { id: string } {
  const digest = createHash('sha256').update(props.contentId).digest('hex')
  return { id: 'post-' + digest.slice(0, 40) }
}

/** Change kinds the runtimes report for a file the turn created. */
const createdKinds = new Set(['a', 'add', 'added', 'create', 'created', 'new'])

/** The entry folders of the posts a conversation created: their `index.md` was added. */
function createdPostPaths(props: { conversation: AgentConversation }): string[] {
  return props.conversation.messages.flatMap((message) =>
    (message.changes ?? []).flatMap((change) =>
      createdKinds.has((change.kind ?? '').toLowerCase()) &&
      posix.basename(change.path) === 'index.md' &&
      posix.dirname(change.path).split('/').includes('posts')
        ? [posix.dirname(change.path)]
        : [],
    ),
  )
}

/**
 * Every post's conversation, keyed by content id. A post's conversation is the
 * one whose subject is the post. A Content Agent conversation started from the
 * agents rail gets the post it created as its subject here, the first time
 * Content Studio looks, unless that post already has a conversation.
 */
async function postConversationMap(props: {
  root: string
  project: ActivityProject
}): Promise<{ conversations: Map<string, AgentConversation> }> {
  const { conversations: all } = await listAgentConversations({ root: props.root })
  const conversations = new Map<string, AgentConversation>()
  // Oldest first, so the conversation that started with a post keeps it.
  const oldestFirst = [...all].sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  )
  for (const conversation of oldestFirst) {
    const contentId =
      conversation.subject?.kind === 'post' ? conversation.subject.contentId : undefined
    if (contentId && !conversations.has(contentId))
      conversations.set(contentId, conversation)
  }
  const unlinked = oldestFirst.flatMap((conversation) => {
    if (conversation.subject || conversation.typeId !== CONTENT_AGENT_TYPE_ID) return []
    const paths = createdPostPaths({ conversation })
    return paths.length ? [{ conversation, paths }] : []
  })
  if (!unlinked.length) return { conversations }
  const { ids } = await postIdsAtPaths({
    project: props.project,
    paths: unlinked.flatMap((item) => item.paths),
  })
  for (const { conversation, paths } of unlinked) {
    const contentId = paths.map((path) => ids[path]).find(Boolean)
    if (!contentId || conversations.has(contentId)) continue
    const linked = await setAgentConversationSubject({
      root: props.root,
      id: conversation.id,
      subject: { kind: 'post', contentId },
    })
    conversations.set(contentId, linked)
  }
  return { conversations }
}

/**
 * A post's Content Agent conversation. With `create`, starts it the first time
 * it is asked for; otherwise reports none until it exists.
 */
export async function postConversation(props: {
  root: string
  project: ActivityProject
  contentId: string
  title?: string
  create?: boolean
  /** A scheduled publish starts it; the agents rail lists it under Scheduled. */
  scheduled?: boolean
}): Promise<{ conversation: AgentConversationSummary | null }> {
  const { conversations } = await postConversationMap(props)
  const existing = conversations.get(props.contentId)
  if (existing)
    return { conversation: summarizeAgentConversation({ conversation: existing }) }
  if (!props.create) return { conversation: null }
  const title = 'Post: ' + (props.title?.trim() || props.contentId)
  const conversation = await createAgentConversation({
    root: props.root,
    id: postConversationId({ contentId: props.contentId }).id,
    input: {
      typeId: CONTENT_AGENT_TYPE_ID,
      title: title.length > 120 ? title.slice(0, 119).trimEnd() + '…' : title,
      subject: {
        kind: 'post',
        contentId: props.contentId,
        ...(props.scheduled ? { scheduled: true as const } : {}),
      },
    },
  })
  return { conversation: summarizeAgentConversation({ conversation }) }
}

/** The existing conversations of several posts, keyed by content id. */
export async function postConversations(props: {
  root: string
  project: ActivityProject
  contentIds: string[]
}): Promise<{ conversations: Record<string, AgentConversationSummary> }> {
  const { conversations } = await postConversationMap(props)
  return {
    conversations: Object.fromEntries(
      [...new Set(props.contentIds)].flatMap((contentId) => {
        const conversation = conversations.get(contentId)
        return conversation
          ? [[contentId, summarizeAgentConversation({ conversation })]]
          : []
      }),
    ),
  }
}
