import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

/** A message the composer sent that the runtime has not persisted yet. */
export type OptimisticChatMessage = {
  id: string
  text: string
  attachments?: string[]
  files?: File[]
  failed?: string
  /** Number of recorded user messages when this message was sent. */
  baseline: number
  createdAt?: string
}

/** A recorded user message, in the shape both runtimes expose. */
export type ChatUserMessage = { text: string; attachments?: string[] }

export const OPTIMISTIC_ATTACHMENTS_ONLY_TEXT = 'Attached files'

const isRecorded = (props: {
  message: OptimisticChatMessage
  recorded: ChatUserMessage
}): boolean => {
  const text = props.message.text.trim()
  const names = props.message.attachments ?? []
  const textMatches =
    Boolean(text) &&
    text !== OPTIMISTIC_ATTACHMENTS_ONLY_TEXT &&
    props.recorded.text.includes(text)
  const attachmentMatches =
    names.length > 0 &&
    names.every(
      (name) =>
        (props.recorded.attachments ?? []).includes(name) ||
        props.recorded.text.includes(name),
    )
  const attachmentOnly = !text || text === OPTIMISTIC_ATTACHMENTS_ONLY_TEXT
  const recordedAttachments =
    attachmentOnly &&
    names.length > 0 &&
    ((props.recorded.attachments ?? []).length > 0 ||
      props.recorded.text.trim().length > 0)
  return textMatches || attachmentMatches || recordedAttachments
}

/**
 * Drop optimistic messages once the runtime records them. Failed messages stay
 * until the user retries or deletes them, and messages sent before the latest
 * recorded user message are kept so an in-flight or failed send is never hidden.
 */
export function reconcileOptimisticMessages(props: {
  messages: OptimisticChatMessage[]
  recorded: ChatUserMessage[]
}): OptimisticChatMessage[] {
  return props.messages.filter((message) => {
    if (message.failed) return true
    if (props.recorded.length <= message.baseline) return true
    return !isRecorded({ message, recorded: props.recorded[props.recorded.length - 1] })
  })
}

type Listener = () => void
const stored = new Map<string, OptimisticChatMessage[]>()
const listeners = new Map<string, Set<Listener>>()
const noMessages: OptimisticChatMessage[] = []

const readStored = (key: string): OptimisticChatMessage[] => stored.get(key) ?? noMessages
const writeStored = (
  key: string,
  update: (current: OptimisticChatMessage[]) => OptimisticChatMessage[],
): void => {
  const current = readStored(key)
  const next = update(current)
  if (next === current) return
  if (next.length) stored.set(key, next)
  else stored.delete(key)
  for (const listener of listeners.get(key) ?? []) listener()
}

/**
 * Messages a composer has sent but the runtime has not recorded yet. With a
 * `storeKey` they outlive the component, so leaving a conversation while a send
 * is in flight and opening it again still shows the message (and its failure)
 * instead of an empty thread.
 */
export function useOptimisticMessages(props: {
  recorded: ChatUserMessage[]
  storeKey?: string
}): {
  messages: OptimisticChatMessage[]
  append: (input: { text: string; files?: File[] }) => string
  markFailed: (id: string, reason: string) => void
  remove: (id: string) => void
} {
  const [local, setLocal] = useState<OptimisticChatMessage[]>([])
  const storeKey = props.storeKey
  const shared = useSyncExternalStore(
    useCallback(
      (listener: Listener) => {
        if (!storeKey) return () => undefined
        const set = listeners.get(storeKey) ?? new Set<Listener>()
        set.add(listener)
        listeners.set(storeKey, set)
        return () => {
          set.delete(listener)
          if (!set.size) listeners.delete(storeKey)
        }
      },
      [storeKey],
    ),
    () => (storeKey ? readStored(storeKey) : noMessages),
  )
  const messages = storeKey ? shared : local
  const setMessages = useCallback(
    (update: (current: OptimisticChatMessage[]) => OptimisticChatMessage[]): void => {
      if (storeKey) writeStored(storeKey, update)
      else setLocal(update)
    },
    [storeKey],
  )
  const latest = useRef(props.recorded)
  latest.current = props.recorded
  const key = props.recorded
    .map(
      (message) => `${message.text}\u0000${(message.attachments ?? []).join('\u0000')}`,
    )
    .join('\u0001')

  useEffect(() => {
    setMessages((current) => {
      const next = reconcileOptimisticMessages({
        messages: current,
        recorded: latest.current,
      })
      return next.length === current.length ? current : next
    })
  }, [key, setMessages])

  const append = useCallback(
    (input: { text: string; files?: File[] }): string => {
      const id = `optimistic-${Date.now()}-${Math.random().toString(36).slice(2)}`
      const files = input.files ?? []
      const text = input.text.trim() || OPTIMISTIC_ATTACHMENTS_ONLY_TEXT
      setMessages((current) => [
        ...current,
        {
          id,
          text,
          ...(files.length > 0
            ? { attachments: files.map((file) => file.name), files }
            : {}),
          baseline: latest.current.length,
          createdAt: new Date().toISOString(),
        },
      ])
      return id
    },
    [setMessages],
  )

  const markFailed = useCallback(
    (id: string, reason: string): void => {
      setMessages((current) =>
        current.map((message) =>
          message.id === id ? { ...message, failed: reason } : message,
        ),
      )
    },
    [setMessages],
  )

  const remove = useCallback(
    (id: string): void => {
      setMessages((current) => current.filter((message) => message.id !== id))
    },
    [setMessages],
  )

  return { messages, append, markFailed, remove }
}
