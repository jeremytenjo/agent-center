import { openConversation } from '@agent-center/modules/conversations/lib/openConversation/openConversation'
import { contentApi } from '../../studioApi'

/**
 * Finds the post's Content Agent conversation, starting it the first time, and
 * opens it in the agents rail.
 */
export async function startPostConversation(props: {
  projectId: string
  id: string
}): Promise<{ conversationId: string }> {
  const { conversation } = await contentApi<{ conversation: { id: string } | null }>({
    body: {
      operation: 'post.conversation',
      projectId: props.projectId,
      id: props.id,
      create: true,
    },
  })
  if (!conversation) throw new Error('Could not start the Content Agent conversation.')
  openConversation({ conversationId: conversation.id })
  return { conversationId: conversation.id }
}
