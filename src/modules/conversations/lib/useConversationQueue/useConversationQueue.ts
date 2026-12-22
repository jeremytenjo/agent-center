import { projectStorageKey } from '@agent-center/utils/project/projectStorage/projectStorage'
import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react'

/** A message waiting in the composer queue until the agent is free. */
export type ComposerQueuedMessage = { id: string; text: string; files: File[] }

type StoredFile = { name: string; type: string; lastModified: number; blob: Blob }
type StoredMessage = { id: string; text: string; files: StoredFile[] }
type QueueState = {
  key: string | null
  messages: ComposerQueuedMessage[]
  ready: boolean
  error: string | null
}
const writes = new Map<string, Promise<void>>()

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('agent-center-message-queue', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('queues')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Queue storage is blocked.'))
  })
}

async function readQueue(props: {
  key: string
}): Promise<{ messages: ComposerQueuedMessage[] }> {
  await writes.get(props.key)
  const db = await database()
  try {
    return await new Promise((resolve, reject) => {
      const request = db
        .transaction('queues', 'readonly')
        .objectStore('queues')
        .get(props.key)
      request.onsuccess = () => {
        const stored = request.result as StoredMessage[] | undefined
        if (!stored) {
          try {
            const legacy = JSON.parse(localStorage.getItem(props.key) ?? '[]') as {
              id: string
              text: string
            }[]
            resolve({
              messages: Array.isArray(legacy)
                ? legacy
                    .filter(
                      (item) =>
                        typeof item.text === 'string' && Boolean(item.text.trim()),
                    )
                    .map((item) => ({ id: item.id, text: item.text, files: [] }))
                : [],
            })
          } catch {
            resolve({ messages: [] })
          }
          return
        }
        resolve({
          messages: stored.map((item) => ({
            id: item.id,
            text: item.text,
            files: item.files.map(
              (file) =>
                new File([file.blob], file.name, {
                  type: file.type,
                  lastModified: file.lastModified,
                }),
            ),
          })),
        })
      }
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

function writeQueue(props: {
  key: string
  messages: ComposerQueuedMessage[]
}): Promise<void> {
  const next = (writes.get(props.key) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const db = await database()
      try {
        await new Promise<void>((resolve, reject) => {
          const transaction = db.transaction('queues', 'readwrite')
          transaction.objectStore('queues').put(
            props.messages.map((item) => ({
              id: item.id,
              text: item.text,
              files: item.files.map((file) => ({
                name: file.name,
                type: file.type,
                lastModified: file.lastModified,
                blob: file,
              })),
            })),
            props.key,
          )
          transaction.oncomplete = () => resolve()
          transaction.onerror = () => reject(transaction.error)
          transaction.onabort = () => reject(transaction.error)
        })
        try {
          localStorage.removeItem(props.key)
        } catch {
          /* IndexedDB remains authoritative. */
        }
      } finally {
        db.close()
      }
    })
  writes.set(props.key, next)
  void next
    .finally(() => {
      if (writes.get(props.key) === next) writes.delete(props.key)
    })
    .catch(() => undefined)
  return next
}

/** The stored queue of an agent conversation, as its pane reads it. */
export function conversationQueueKey(props: { conversationId: string }): { key: string } {
  return { key: `ac:agent-queue:conversation:${props.conversationId}` }
}

/**
 * Adds a message to a conversation's stored queue before its pane opens. The
 * pane sends it once loaded, showing the message and its working state while
 * the agent starts instead of waiting for the server to accept the turn.
 */
export async function enqueueConversationMessage(props: {
  conversationId: string
  message: ComposerQueuedMessage
}): Promise<void> {
  const key = projectStorageKey(conversationQueueKey(props))
  const { messages } = await readQueue({ key })
  await writeQueue({ key, messages: [...messages, props.message] })
}

export function useConversationQueue(props: { queueKey: string | null }): {
  messages: ComposerQueuedMessage[]
  setMessages: (value: SetStateAction<ComposerQueuedMessage[]>) => void
  ready: boolean
  error: string | null
} {
  const [state, setState] = useState<QueueState>({
    key: null,
    messages: [],
    ready: false,
    error: null,
  })
  const current = useRef(state)
  useEffect(() => {
    let cancelled = false
    const scopedKey = props.queueKey ? projectStorageKey({ key: props.queueKey }) : null
    const initial: QueueState = {
      key: props.queueKey,
      messages: [],
      ready: !props.queueKey,
      error: null,
    }
    current.current = initial
    setState(initial)
    if (props.queueKey)
      void readQueue({ key: scopedKey! })
        .then(({ messages }) => {
          if (cancelled) return
          const loaded = { key: props.queueKey, messages, ready: true, error: null }
          current.current = loaded
          setState(loaded)
        })
        .catch(() => {
          if (cancelled) return
          const failed = {
            key: props.queueKey,
            messages: [],
            ready: false,
            error: 'Queued messages could not be restored in this browser.',
          }
          current.current = failed
          setState(failed)
        })
    return () => {
      cancelled = true
    }
  }, [props.queueKey])
  const setMessages = useCallback(
    (value: SetStateAction<ComposerQueuedMessage[]>): void => {
      if (
        !props.queueKey ||
        current.current.key !== props.queueKey ||
        !current.current.ready
      )
        return
      const messages =
        typeof value === 'function' ? value(current.current.messages) : value
      const next = { ...current.current, messages }
      current.current = next
      setState(next)
      void writeQueue({
        key: projectStorageKey({ key: props.queueKey }),
        messages,
      }).catch(() => {
        if (current.current.key !== props.queueKey) return
        const failed = {
          ...current.current,
          error: 'Queued messages could not be saved in this browser.',
        }
        current.current = failed
        setState(failed)
      })
    },
    [props.queueKey],
  )
  return {
    messages: state.key === props.queueKey ? state.messages : [],
    setMessages,
    ready: state.key === props.queueKey && state.ready,
    error: state.key === props.queueKey ? state.error : null,
  }
}
