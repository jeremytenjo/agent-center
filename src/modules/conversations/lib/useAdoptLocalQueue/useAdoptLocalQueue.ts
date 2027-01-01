import { useEffect, useRef } from 'react'

import type { useConversationQueue } from '../useConversationQueue/useConversationQueue'

/** Local queue ids are `queued-<epoch ms>…`; that is when the message was written. */
export function writtenAt(id: string): { queuedAt?: string } {
  const time = Number(/^queued-(\d{12,})/.exec(id)?.[1])
  return Number.isSafeInteger(time) ? { queuedAt: new Date(time).toISOString() } : {}
}

/**
 * Hands messages stored in this browser to the server's message queue, once.
 * They are a new conversation's first message, passed to its pane, or a queue
 * saved before queueing moved to the server. When the agent is idle with an
 * empty server queue, the first message is sent directly so it shows with the
 * working state at once; the rest queue on the server in their order.
 */
export function useAdoptLocalQueue(props: {
  local: ReturnType<typeof useConversationQueue>
  /** The target and its server queue have loaded. */
  ready: boolean
  canSendFirst: boolean
  send: (message: { text: string; files: File[] }) => Promise<boolean>
  enqueue: (message: {
    text: string
    files: File[]
    queuedAt?: string
  }) => Promise<boolean>
}) {
  const { local } = props
  const adopting = useRef(false)
  useEffect(() => {
    if (!props.ready || !local.ready || adopting.current || local.messages.length === 0)
      return
    adopting.current = true
    const stored = local.messages
    local.setMessages([])
    void (async () => {
      const [first, ...rest] = stored
      // A failed direct send shows in the thread with Retry, so it is not queued again.
      if (props.canSendFirst) await props.send(first)
      // Each keeps the time it was written, so stored messages from several
      // devices take their places among each other instead of arrival order.
      for (const message of props.canSendFirst ? rest : stored)
        await props.enqueue({ ...message, ...writtenAt(message.id) })
    })().finally(() => {
      adopting.current = false
    })
  }, [props.ready, local.ready, local.messages.length])
}
