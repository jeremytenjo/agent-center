import { openConversation } from '@agent-center/modules/conversations/lib/openConversation/openConversation'
import { apiDelete, apiPost } from '@agent-center/utils/api/api/api'

type Seen = { name: string; habit?: string }

const open = (conversationId: string, onOpen?: (id: string) => void) =>
  onOpen ? onOpen(conversationId) : openConversation({ conversationId })

/**
 * Adds a job. A job that needs setup starts its Personal Assistant
 * conversation.
 */
export async function addJob(props: {
  id: string
  seen: Seen
  onOpenConversation?: (conversationId: string) => void
}): Promise<void> {
  const { conversationId } = await apiPost<{ conversationId?: string }>({
    path: `/api/jobs/${props.id}/add`,
    body: {
      name: props.seen.name,
      ...(props.seen.habit ? { habit: props.seen.habit } : {}),
    },
  })
  if (conversationId) open(conversationId, props.onOpenConversation)
}

export async function setJobOn(props: {
  id: string
  on: boolean
  seen: Seen
}): Promise<void> {
  await apiPost({
    path: `/api/jobs/${props.id}/on`,
    body: {
      on: props.on,
      name: props.seen.name,
      ...(props.seen.habit ? { habit: props.seen.habit } : {}),
    },
  })
}

export async function runJobNow(props: {
  id: string
  scheduleId?: string
  onOpenConversation?: (conversationId: string) => void
}): Promise<void> {
  const { conversationId } = await apiPost<{ conversationId: string }>({
    path: `/api/jobs/${props.id}/run`,
    body: props.scheduleId ? { scheduleId: props.scheduleId } : {},
  })
  open(conversationId, props.onOpenConversation)
}

export async function removeJob(props: { id: string }): Promise<void> {
  await apiDelete({ path: `/api/jobs/${props.id}`, body: {} })
}

/** Starts a Personal Assistant conversation that writes a new job with the person. */
export async function startNewJob(props?: {
  onOpenConversation?: (conversationId: string) => void
}): Promise<void> {
  const { conversationId } = await apiPost<{ conversationId: string }>({
    path: '/api/jobs/new',
    body: {},
  })
  open(conversationId, props?.onOpenConversation)
}
