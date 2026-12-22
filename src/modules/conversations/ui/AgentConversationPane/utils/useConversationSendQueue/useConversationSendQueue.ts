import { useEffect, useState, type RefObject } from 'react'

import {
  conversationQueueKey,
  useConversationQueue,
} from '@agent-center/modules/conversations/lib'
import type { ComposerQueuedMessage } from '../../../../lib/useConversationQueue/useConversationQueue'

/**
 * Messages written while the agent is busy. The queue sends its first message
 * whenever the conversation is idle, unless a failed send or Stop paused it;
 * sending, steering, or queueing again resumes it.
 */
export function useConversationSendQueue(props: {
  conversationId: string
  /** The loaded conversation's id; the queue waits until it is known. */
  loadedId: string | undefined
  busy: boolean
  sending: boolean
  paused: RefObject<boolean>
  send: (message: { text: string; files: File[] }) => Promise<boolean>
}) {
  const [open, setOpen] = useState(true)
  const { messages, setMessages, ready, error } = useConversationQueue({
    queueKey: conversationQueueKey({ conversationId: props.conversationId }).key,
  })
  const idle = !props.busy && !props.sending

  // A queued message leaves the queue as it is sent; a send that fails puts it back.
  const sendQueued = async (message: ComposerQueuedMessage): Promise<void> => {
    setMessages((current) => current.filter((item) => item.id !== message.id))
    if (!(await props.send({ text: message.text, files: message.files })))
      setMessages((current) => [message, ...current])
  }

  useEffect(() => {
    if (
      !ready ||
      !props.loadedId ||
      !idle ||
      props.paused.current ||
      messages.length === 0
    )
      return
    void sendQueued(messages[0])
  }, [ready, props.busy, props.sending, props.loadedId, messages.length])

  const enqueue = (message: { text: string; files: File[] }): void => {
    setMessages((current) => [
      ...current,
      {
        id: `queued-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        text: message.text,
        files: message.files,
      },
    ])
    setOpen(true)
    props.paused.current = false
  }

  return {
    ready,
    error,
    enqueue,
    /** The composer's `queued` props. */
    composer: {
      messages,
      open,
      disabled: !idle,
      onToggle: () => setOpen((current) => !current),
      onUpdate: (id: string, text: string) =>
        setMessages((current) =>
          current.map((item) => (item.id === id ? { ...item, text } : item)),
        ),
      onDelete: (id: string) =>
        setMessages((current) => current.filter((item) => item.id !== id)),
      onSend: (message: ComposerQueuedMessage) => void sendQueued(message),
      onSendAll: () => {
        props.paused.current = false
        if (idle && messages[0]) void sendQueued(messages[0])
      },
      onSteer: () => {
        props.paused.current = false
      },
    },
  }
}
