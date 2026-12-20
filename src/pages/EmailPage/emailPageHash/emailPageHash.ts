/** The Email page's address for an account, thread and agent conversation. */
export function emailPageHash(props: {
  accountId?: string
  threadId?: string
  conversationId?: string
}): string {
  const params = new URLSearchParams({
    ...(props.threadId ? { thread: props.threadId } : {}),
    ...(props.conversationId ? { conversation: props.conversationId } : {}),
  })
  const query = params.size > 0 ? `?${params}` : ''
  return props.accountId
    ? `#/email/${encodeURIComponent(props.accountId)}${query}`
    : `#/email${query}`
}
