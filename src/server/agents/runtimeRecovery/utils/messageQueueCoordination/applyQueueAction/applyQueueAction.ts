import {
  discardQueuedAttachments,
  newQueuedMessage,
  type MessageQueueTarget,
  type QueuedMessage,
  type TargetQueue,
} from '../../../../messageQueue/messageQueueStore/messageQueueStore'
import type { MessageQueueAction } from '../messageQueueCoordination'

type Change = <T>(
  target: MessageQueueTarget,
  apply: (queue: TargetQueue) => { queue: TargetQueue; result: T },
) => Promise<{ queue: TargetQueue; result: T }>

/** A past time as given, or now for a missing, invalid or future one. */
function writtenAt(value: string | undefined): string {
  const now = Date.now()
  const time = value ? Date.parse(value) : Number.NaN
  return new Date(Number.isFinite(time) && time < now ? time : now).toISOString()
}

/**
 * Puts a message before the first queued message written after it, so one a
 * device stored earlier takes its place among messages other devices queued.
 */
function insertByTime(
  messages: QueuedMessage[],
  message: QueuedMessage,
): QueuedMessage[] {
  const index = messages.findIndex((item) => item.queuedAt > message.queuedAt)
  return index < 0
    ? [...messages, message]
    : [...messages.slice(0, index), message, ...messages.slice(index)]
}

/**
 * Applies one change to a target's queue. Several devices may act on the same
 * queue, so removing or sending now a message that already left is a no-op;
 * an edit that arrives after its message was sent is reported, since it was lost.
 */
export async function applyQueueAction(props: {
  root: string
  target: MessageQueueTarget
  request: Exclude<MessageQueueAction, { action: 'view' }>
  change: Change
}): Promise<void> {
  const { request, target } = props
  if (request.action === 'enqueue') {
    if (!request.message.trim() && request.attachments.length === 0)
      throw new Error('Write a message or attach a file before queueing.')
    const message = {
      ...newQueuedMessage({
        text: request.message.trim(),
        attachments: request.attachments,
      }),
      queuedAt: writtenAt(request.queuedAt),
    }
    await props.change(target, (queue) => ({
      queue: { ...queue, messages: insertByTime(queue.messages, message), paused: null },
      result: null,
    }))
    return
  }
  if (request.action === 'resume') {
    await props.change(target, (queue) => ({
      queue: { ...queue, paused: null },
      result: null,
    }))
    return
  }
  const { result } = await props.change(target, (queue) => {
    const found = queue.messages.find((message) => message.id === request.messageId)
    if (!found) {
      if (request.action === 'update')
        throw new Error('That message was already sent, so the edit was not saved.')
      return { queue, result: null }
    }
    if (request.action === 'update') {
      if (!request.message.trim() && found.attachments.length === 0)
        throw new Error('A queued message needs text or an attachment.')
      return {
        queue: {
          ...queue,
          messages: queue.messages.map((message) =>
            message.id === found.id
              ? { ...message, text: request.message.trim() }
              : message,
          ),
        },
        result: null,
      }
    }
    const rest = queue.messages.filter((message) => message.id !== found.id)
    if (request.action === 'remove')
      return { queue: { ...queue, messages: rest }, result: found }
    return { queue: { ...queue, messages: [found, ...rest], paused: null }, result: null }
  })
  if (result) await discardQueuedAttachments({ root: props.root, messages: [result] })
}
