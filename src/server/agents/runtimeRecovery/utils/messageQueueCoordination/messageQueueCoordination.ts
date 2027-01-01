import {
  isAgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { applyQueueAction } from './applyQueueAction/applyQueueAction'
import {
  discardQueuedAttachments,
  messageQueueKey,
  messageQueueView,
  readMessageQueueStore,
  updateTargetQueue,
  type MessageQueueTarget,
  type MessageQueueView,
  type QueuedAttachment,
  type QueuedMessage,
  type TargetQueue,
} from '../../../messageQueue/messageQueueStore/messageQueueStore'

export type MessageQueueAction =
  | { action: 'view' }
  | {
      action: 'enqueue'
      message: string
      attachments: QueuedAttachment[]
      /** When the message was written, for one a device stored before queueing moved here. */
      queuedAt?: string
    }
  | { action: 'update'; messageId: string; message: string }
  | { action: 'remove'; messageId: string }
  | { action: 'sendNow'; messageId: string }
  | { action: 'resume' }

const QUEUE_LOCK = 'message-queue'

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * The server's message queue: messages a person wrote while their agent was
 * busy, sent one at a time as the agent becomes idle. It lives in the runtime
 * supervisor, above every provider runtime, so conversations and feature
 * agents queue the same way whether they run on DSH, Codex, Claude or
 * Antigravity, and the queue keeps draining with no app or phone open.
 */
export function createMessageQueueCoordinator(props: {
  root: string
  withLock: <T>(key: string, action: () => Promise<T>) => Promise<T>
  /** Whether the target can take a turn now. Must not take agent locks. */
  isIdle: (target: MessageQueueTarget) => boolean | Promise<boolean>
  send: (target: MessageQueueTarget, message: QueuedMessage) => Promise<unknown>
}) {
  const locked = <T>(action: () => Promise<T>) => props.withLock(QUEUE_LOCK, action)
  const change = <T>(
    target: MessageQueueTarget,
    apply: (queue: TargetQueue) => { queue: TargetQueue; result: T },
  ) => locked(() => updateTargetQueue({ root: props.root, target, change: apply }))

  const view = async (target: MessageQueueTarget): Promise<MessageQueueView> => {
    const store = await readMessageQueueStore({ root: props.root })
    return messageQueueView(store.queues[messageQueueKey(target)])
  }

  /** Sends the target's next message when it is idle and not paused. */
  const drainTarget = async (target: MessageQueueTarget): Promise<boolean> => {
    const next = await locked(async () => {
      const store = await readMessageQueueStore({ root: props.root })
      const queue = store.queues[messageQueueKey(target)]
      if (!queue || queue.paused || queue.messages.length === 0) return null
      if (!(await props.isIdle(target))) return null
      const taken = await updateTargetQueue({
        root: props.root,
        target,
        change: (current) => ({
          queue: { ...current, messages: current.messages.slice(1) },
          result: current.messages[0],
        }),
      })
      return taken.result ?? null
    })
    if (!next) return false
    try {
      await props.send(target, next)
      return true
    } catch (error) {
      // A turn that raced ours waits for the next pass; any other failure
      // pauses the queue with its reason until the person sends or resumes.
      const busy = isAgentCenterError(error) && error.code === ERROR_CODES.conflict
      await change(target, (queue) => ({
        queue: {
          ...queue,
          messages: [next, ...queue.messages],
          paused: busy
            ? queue.paused
            : { reason: errorText(error), at: new Date().toISOString() },
        },
        result: null,
      })).catch(() => undefined)
      return false
    }
  }

  let draining: Promise<void> | null = null
  let again = false
  /** One pass over every target's queue; a call during a pass runs one more. */
  const drain = (): Promise<void> => {
    if (draining) {
      again = true
      return draining
    }
    draining = (async () => {
      do {
        again = false
        const store = await readMessageQueueStore({ root: props.root })
        for (const queue of Object.values(store.queues))
          await drainTarget(queue.target).catch(() => undefined)
      } while (again)
    })().finally(() => {
      draining = null
    })
    return draining
  }

  const handle = async (
    target: MessageQueueTarget,
    request: MessageQueueAction,
  ): Promise<MessageQueueView & { delivered: boolean }> => {
    if (request.action !== 'view')
      await applyQueueAction({ change, target, request, root: props.root })
    const delivered =
      request.action === 'enqueue' ||
      request.action === 'sendNow' ||
      request.action === 'resume'
        ? await drainTarget(target)
        : false
    return { ...(await view(target)), delivered }
  }

  /**
   * Starts a typed message now when the target is idle with nothing queued;
   * otherwise, or when another turn wins the race to start, queues it behind
   * the others, so messages from every device keep the order they arrived in.
   * Never waits for a drain: callers may hold the target's agent lock.
   */
  const sendOrQueue = async <T>(
    target: MessageQueueTarget,
    message: { text: string; attachments: QueuedAttachment[] },
    start: () => Promise<T>,
  ): Promise<T | { delivered: false; queued: true }> => {
    const waiting = (await view(target)).messages.length > 0
    if (!waiting && (await props.isIdle(target))) {
      try {
        return await start()
      } catch (error) {
        if (!isAgentCenterError(error) || error.code !== ERROR_CODES.conflict) throw error
      }
    }
    await applyQueueAction({
      change,
      target,
      root: props.root,
      request: {
        action: 'enqueue',
        message: message.text,
        attachments: message.attachments,
      },
    })
    void drain()
    return { delivered: false, queued: true }
  }

  return {
    handle,
    view,
    drain,
    sendOrQueue,
    /** Holds the queue after Stop, so the next message waits for the person. */
    pause: (target: MessageQueueTarget, reason: string) =>
      change(target, (queue) => ({
        queue: queue.messages.length
          ? { ...queue, paused: { reason, at: new Date().toISOString() } }
          : queue,
        result: null,
      })),
    /** Drops a deleted or archived target's queue and its staged uploads. */
    removeTarget: async (target: MessageQueueTarget) => {
      const { result } = await change(target, (queue) => ({
        queue: { ...queue, messages: [], paused: null },
        result: queue.messages,
      }))
      await discardQueuedAttachments({ root: props.root, messages: result })
    },
  }
}

export type MessageQueueCoordinator = ReturnType<typeof createMessageQueueCoordinator>
