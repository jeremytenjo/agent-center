import {
  getAgentConversation,
  updateAgentConversation,
} from '../../../../core/agents/agentConversations/agentConversations'
import { generateConversationTitle } from '../../../../core/agents/generateConversationTitle/generateConversationTitle'

/**
 * Replaces the placeholder title taken from the first message with a short
 * generated one, in the background. It keeps the placeholder when the model
 * fails, and never overwrites a title the user changed in the meantime.
 */
export async function refineConversationTitle(props: {
  root: string
  conversationId: string
  placeholder: string
  message: string
  attachments?: { name: string }[]
  /** The runner's write queue, so this does not race other conversation writes. */
  settle: <T>(write: () => Promise<T>) => Promise<T>
  /** Replaces the model call in tests. */
  generate?: typeof generateConversationTitle
}): Promise<void> {
  const { title } = await (props.generate ?? generateConversationTitle)({
    root: props.root,
    message: props.message,
    ...(props.attachments ? { attachments: props.attachments } : {}),
  }).catch(() => ({ title: undefined }))
  if (!title || title === props.placeholder) return
  await props
    .settle(async () => {
      const conversation = await getAgentConversation({
        root: props.root,
        id: props.conversationId,
      })
      if (conversation.title !== props.placeholder) return
      await updateAgentConversation({
        root: props.root,
        id: props.conversationId,
        input: { title },
      })
    })
    .catch(() => undefined)
}
