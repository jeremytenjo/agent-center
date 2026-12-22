import { openConversation } from '@agent-center/modules/conversations/lib/openConversation/openConversation'
import { apiPost } from '@agent-center/utils/api/api/api'

const POSTHOG_SETUP_PROMPT =
  'Help me set up PostHog analytics for this project. Check the codebase for any existing PostHog configuration, help me set the host and project id in hq/hq.json, and guide me through adding my PostHog personal API key in Analytics.'

/**
 * Starts a Task conversation in the agents rail to help configure PostHog
 * analytics for the current project.
 */
export async function startPosthogSetupConversation(): Promise<{
  conversationId: string
}> {
  const { conversation } = await apiPost<{ conversation: { id: string } }>({
    path: '/api/agent-conversations',
    body: { typeId: 'task', title: 'Set up PostHog analytics' },
  })
  openConversation({ conversationId: conversation.id })
  await apiPost({
    path: `/api/agent-conversations/${encodeURIComponent(conversation.id)}/messages`,
    body: { message: POSTHOG_SETUP_PROMPT, attachments: [] },
  }).catch(() => undefined)
  return { conversationId: conversation.id }
}
