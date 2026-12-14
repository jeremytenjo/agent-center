import { createHash } from 'node:crypto'
import {
  createAgentConversation,
  getAgentConversation,
  summarizeAgentConversation,
  type AgentConversationSummary,
} from '../../../../../core/agents/agentConversations/agentConversations'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { CONTENT_AGENT_TYPE_ID } from '../../../../../schemas/agentType.schema'

/**
 * The id of a post's conversation, derived from its content id on the server.
 * The same post always maps to the same conversation, so creation is
 * idempotent and the post file never records a local conversation id.
 */
export function postConversationId(props: { contentId: string }): { id: string } {
  const digest = createHash('sha256').update(props.contentId).digest('hex')
  return { id: 'post-' + digest.slice(0, 40) }
}

const isMissing = (error: unknown) =>
  error instanceof AgentCenterError && error.code === ERROR_CODES.selectionNotFound

/**
 * A post's Content Agent conversation. With `create`, starts it the first time
 * it is asked for; otherwise reports none until it exists.
 */
export async function postConversation(props: {
  root: string
  contentId: string
  title?: string
  create?: boolean
}): Promise<{ conversation: AgentConversationSummary | null }> {
  const { id } = postConversationId({ contentId: props.contentId })
  const existing = await getAgentConversation({ root: props.root, id }).catch(
    (error: unknown) => {
      if (isMissing(error)) return null
      throw error
    },
  )
  if (existing)
    return { conversation: summarizeAgentConversation({ conversation: existing }) }
  if (!props.create) return { conversation: null }
  const title = 'Post: ' + (props.title?.trim() || props.contentId)
  const conversation = await createAgentConversation({
    root: props.root,
    id,
    input: {
      typeId: CONTENT_AGENT_TYPE_ID,
      title: title.length > 120 ? title.slice(0, 119).trimEnd() + '…' : title,
      subject: { kind: 'post', contentId: props.contentId },
    },
  })
  return { conversation: summarizeAgentConversation({ conversation }) }
}

/** The existing conversations of several posts, keyed by content id. */
export async function postConversations(props: {
  root: string
  contentIds: string[]
}): Promise<{ conversations: Record<string, AgentConversationSummary> }> {
  const found = await Promise.all(
    [...new Set(props.contentIds)].map(async (contentId) => ({
      contentId,
      ...(await postConversation({ root: props.root, contentId })),
    })),
  )
  return {
    conversations: Object.fromEntries(
      found.flatMap((item) =>
        item.conversation ? [[item.contentId, item.conversation]] : [],
      ),
    ),
  }
}
