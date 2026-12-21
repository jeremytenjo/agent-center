import type { ListedAgentConversations } from '../../agentCenterTypes'

export function AgentConversationErrors(props: {
  data: ListedAgentConversations | null
}) {
  const error = props.data?.typesError ?? null
  const conversationErrors = props.data?.conversationErrors ?? []
  if (!error && conversationErrors.length === 0) return null
  return (
    <p role='alert' className='px-1 text-xs text-destructive'>
      {[error, ...conversationErrors.map((failure) => failure.message)]
        .filter(Boolean)
        .join(' ')}
    </p>
  )
}
