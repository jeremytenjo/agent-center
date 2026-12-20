import { phonePageUrl } from '../phoneUrls/phoneUrls'

export type PushConversation = {
  id: string
  title: string
  workingSince?: string
  lastError?: string
  lastActivityAt?: string
  archivedAt?: string
}

/** A feature agent's chat, which a push opens instead of a conversation. */
export type PushFeatureTarget = { featureId: string; agentId: string }

export type PushAttention = {
  conversationId: string
  feature?: PushFeatureTarget & { agentName: string }
  approval: { id: string; title: string } | null
  question: { id: string; text: string } | null
}

type EventTarget = { conversationId: string; title: string; feature?: PushFeatureTarget }

export type PushEvent =
  | (EventTarget & { kind: 'finished' })
  | (EventTarget & { kind: 'failed'; detail: string })
  | (EventTarget & { kind: 'approval'; detail: string })
  | (EventTarget & { kind: 'question'; detail: string })

/** What one project looked like at the last poll. */
export type PushProjectState = {
  activity: Map<string, string>
  waiting: Set<string>
}

/**
 * Compares a project's conversations with the last poll. A turn that ended
 * since then (its activity time moved and it is no longer working) finishes or
 * fails; an approval or question not seen before asks for the person. The
 * first poll only records a baseline, so turning notifications on never
 * replays old turns.
 */
export function detectPushEvents(props: {
  previous: PushProjectState | null
  conversations: PushConversation[]
  attention: PushAttention[]
}): { events: PushEvent[]; next: PushProjectState } {
  const next: PushProjectState = { activity: new Map(), waiting: new Set() }
  const events: PushEvent[] = []
  const titles = new Map(props.conversations.map((item) => [item.id, item.title]))

  props.conversations.forEach((conversation) => {
    if (conversation.archivedAt || !conversation.lastActivityAt) return
    next.activity.set(conversation.id, conversation.lastActivityAt)
    if (!props.previous || conversation.workingSince) return
    if (props.previous.activity.get(conversation.id) === conversation.lastActivityAt)
      return
    events.push(
      conversation.lastError
        ? {
            kind: 'failed',
            conversationId: conversation.id,
            title: conversation.title,
            detail: conversation.lastError,
          }
        : {
            kind: 'finished',
            conversationId: conversation.id,
            title: conversation.title,
          },
    )
  })

  props.attention.forEach((item) => {
    const target: EventTarget = item.feature
      ? {
          conversationId: item.conversationId,
          title: item.feature.agentName,
          feature: { featureId: item.feature.featureId, agentId: item.feature.agentId },
        }
      : {
          conversationId: item.conversationId,
          title: titles.get(item.conversationId) ?? 'Conversation',
        }
    const owner = item.feature
      ? `feature\u0000${item.feature.featureId}\u0000${item.feature.agentId}`
      : item.conversationId
    if (item.approval) {
      const key = `${owner}\u0000approval\u0000${item.approval.id}`
      next.waiting.add(key)
      if (props.previous && !props.previous.waiting.has(key))
        events.push({ ...target, kind: 'approval', detail: item.approval.title })
    }
    if (item.question) {
      const key = `${owner}\u0000question\u0000${item.question.id}`
      next.waiting.add(key)
      if (props.previous && !props.previous.waiting.has(key))
        events.push({ ...target, kind: 'question', detail: item.question.text })
    }
  })

  return { events, next }
}

const clip = (text: string, length: number): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat
}

/** The notification a phone shows for an event. */
export function pushNotificationText(props: {
  event: PushEvent
  projectName: string
  /** The agent's last message, for a finished turn. */
  lastAgentText?: string
}): { title: string; body: string } {
  const title = clip(`${props.event.title} · ${props.projectName}`, 120)
  const { event } = props
  if (event.kind === 'approval')
    return { title, body: clip(`Needs your approval: ${event.detail}`, 300) }
  if (event.kind === 'question')
    return { title, body: clip(`Has a question: ${event.detail}`, 300) }
  if (event.kind === 'failed')
    return { title, body: clip(`Stopped with an error: ${event.detail}`, 300) }
  return {
    title,
    body: props.lastAgentText ? clip(props.lastAgentText, 300) : 'Finished its turn.',
  }
}

/** The page a push or inbox notification opens, and the tag that groups it. */
export function pushRoute(props: {
  projectId?: string
  conversationId?: string
  personal?: boolean
  email?: { accountId: string; threadId: string }
  feature?: { featureId: string; agentId?: string }
}): { url: string; tag: string } {
  if (props.email)
    return {
      url: phonePageUrl({ kind: 'email', ...props.email }),
      tag: `email:${props.email.accountId}:${props.email.threadId}`,
    }
  if (props.personal)
    return {
      url: phonePageUrl({
        kind: 'personal',
        ...(props.conversationId ? { conversationId: props.conversationId } : {}),
      }),
      tag: `personal:${props.conversationId ?? ''}`,
    }
  const projectId = props.projectId ?? ''
  if (props.feature)
    return {
      url: phonePageUrl({ kind: 'feature', projectId, ...props.feature }),
      tag: props.feature.agentId
        ? `${projectId}:${props.feature.featureId}:${props.feature.agentId}`
        : `${projectId}:${props.feature.featureId}`,
    }
  return {
    url: props.conversationId
      ? phonePageUrl({
          kind: 'conversation',
          projectId,
          conversationId: props.conversationId,
        })
      : phonePageUrl({ kind: 'project', projectId }),
    tag: `${projectId}:${props.conversationId ?? ''}`,
  }
}
