import type { AgentConversationMessage } from '../../../../../../schemas/agentType.schema'
import { apiUrl } from '../../../../../../utils/api/api/api'

/** Downloads a conversation's stored attachments as files, to edit or resend a message. */
export async function loadConversationAttachments(props: {
  conversationId: string
  messages: AgentConversationMessage[]
  ids: string[]
  scope?: 'project' | 'global'
}): Promise<{ files: File[] }> {
  const scopeQuery = props.scope === 'global' ? '?scope=global' : ''
  const files = await Promise.all(
    props.ids.map(async (id) => {
      const file = props.messages
        .flatMap((message) => message.attachments ?? [])
        .find((item) => item.id === id)
      if (!file) throw new Error('An attachment is no longer available.')
      const response = await fetch(
        apiUrl(
          `/api/agent-conversations/${encodeURIComponent(props.conversationId)}/attachments/${encodeURIComponent(id)}${scopeQuery}`,
        ),
      )
      if (!response.ok) throw new Error(`Could not load ${file.name}.`)
      return new File([await response.blob()], file.name)
    }),
  )
  return { files }
}
