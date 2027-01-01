import { useEffect, useRef, useState } from 'react'

import {
  conversationQueueKey,
  useConversationQueue,
} from '../../../../lib/useConversationQueue/useConversationQueue'
import {
  useServerMessageQueue,
  type MessageQueueView,
} from '../../../../lib/useServerMessageQueue/useServerMessageQueue'
import { useAdoptLocalQueue } from '../../../../lib/useAdoptLocalQueue/useAdoptLocalQueue'

/**
 * Messages written while the agent is busy, held in the server's message
 * queue. The runtime supervisor sends them one at a time as the agent becomes
 * idle, on every provider, even with this device closed. Stop or a failed send
 * pauses the queue; queueing again or Send all resumes it.
 */
export function useConversationSendQueue(props: {
  conversationId: string
  /** The loaded conversation's id; the queue waits until it is known. */
  loadedId: string | undefined
  busy: boolean
  sending: boolean
  /** A path under the conversation's API route, scoped like the pane. */
  conversationPath: (suffix?: string) => string
  view: MessageQueueView | undefined
  refresh: () => unknown
  scope?: 'project' | 'global'
  send: (message: { text: string; files: File[] }) => Promise<boolean>
}) {
  const [open, setOpen] = useState(true)
  const queuePath = (suffix = '', query?: string): string => {
    const path = props.conversationPath(`/queue${suffix}`)
    return query ? `${path}${path.includes('?') ? '&' : '?'}${query}` : path
  }
  const server = useServerMessageQueue({
    queuePath: props.loadedId ? queuePath : null,
    view: props.view,
    refresh: props.refresh,
    ...(props.scope === 'global' ? { uploadScope: 'global' as const } : {}),
  })
  // Messages this device stored before the queue moved to the server, and a
  // first message a new conversation hands to its pane.
  const local = useConversationQueue({
    queueKey: conversationQueueKey({ conversationId: props.conversationId }).key,
  })
  const idle = !props.busy && !props.sending
  useAdoptLocalQueue({
    local,
    ready: Boolean(props.loadedId),
    canSendFirst: idle && (props.view?.messages.length ?? 0) === 0,
    send: props.send,
    enqueue: server.enqueue,
  })
  const enqueued = useRef(0)
  useEffect(() => {
    if (server.messages.length > enqueued.current) setOpen(true)
    enqueued.current = server.messages.length
  }, [server.messages.length])

  return {
    ready: Boolean(props.loadedId),
    error: server.error ?? local.error,
    paused: server.paused,
    enqueue: (message: { text: string; files: File[] }): void => {
      setOpen(true)
      void server.enqueue(message)
    },
    /** The composer's `queued` props. */
    composer: {
      messages: server.messages,
      open,
      disabled: false,
      paused: server.paused,
      onToggle: () => setOpen((current) => !current),
      onUpdate: (id: string, text: string) => void server.update(id, text),
      onDelete: (id: string) => void server.remove(id),
      onSend: (message: { id: string }) => void server.sendNow(message.id),
      onSendAll: () => void server.resume(),
      onSteer: () => {
        if (server.paused) void server.resume()
      },
    },
  }
}
