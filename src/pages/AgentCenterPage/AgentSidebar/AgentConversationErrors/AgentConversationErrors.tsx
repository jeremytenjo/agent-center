import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import type { ListedAgentConversations } from '../../agentCenterTypes'

export function AgentConversationErrors(props: {
  data: ListedAgentConversations | null
}) {
  const error = props.data?.typesError ?? null
  const conversationErrors = props.data?.conversationErrors ?? []
  if (!error && conversationErrors.length === 0) return null
  return (
    <ErrorMessage
      size='sm'
      message={[error, ...conversationErrors.map((failure) => failure.message)]
        .filter(Boolean)
        .join(' ')}
    />
  )
}
