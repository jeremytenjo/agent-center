import { apiPost } from '@agent-center/utils/api/api/api'

export type ConversationInboxAction =
  | 'read'
  | 'unread'
  | 'pin'
  | 'unpin'
  | 'archive'
  | 'unarchive'

/** Applies an inbox state transition to a project or global agent conversation. */
export async function postConversationInboxAction(props: {
  conversationId: string
  action: ConversationInboxAction
  scope?: 'global'
}): Promise<{ ok: true }> {
  const suffix = props.scope === 'global' ? '?scope=global' : ''
  await apiPost({
    path: `/api/agent-conversations/${encodeURIComponent(props.conversationId)}/inbox${suffix}`,
    body: { action: props.action },
  })
  return { ok: true }
}
