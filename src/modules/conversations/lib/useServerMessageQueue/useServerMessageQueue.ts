import { useEffect, useMemo, useRef, useState } from 'react'
import { z } from 'zod'

import { apiDelete, apiPost, apiUrl } from '../../../../utils/api/api/api'
import { uploadChatAttachments } from '../uploadChatAttachments/uploadChatAttachments'
import type { ComposerQueuedMessage } from '../useConversationQueue/useConversationQueue'

export const messageQueueViewSchema = z.object({
  messages: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      attachments: z.array(z.object({ name: z.string() })),
    }),
  ),
  paused: z.object({ reason: z.string() }).nullable(),
})

/** A conversation's or feature agent's queue as the server keeps it. */
export type MessageQueueView = z.infer<typeof messageQueueViewSchema>

const queueResponseSchema = messageQueueViewSchema.extend({ delivered: z.boolean() })

const EMPTY: MessageQueueView = { messages: [], paused: null }

/** Queued attachments already downloaded for previews, by queue path and message. */
const loadedFiles = new Map<string, File[]>()

async function loadQueuedFiles(props: {
  path: (suffix?: string, query?: string) => string
  message: MessageQueueView['messages'][number]
}): Promise<File[]> {
  return Promise.all(
    props.message.attachments.map(async (file, index) => {
      const response = await fetch(
        apiUrl(props.path(`/${props.message.id}/attachments/${index}`, 'preview=1')),
      )
      if (!response.ok) return new File([], file.name)
      const blob = await response.blob()
      return new File([blob], file.name, { type: blob.type })
    }),
  )
}

/**
 * The server's message queue for one conversation or feature agent. The
 * runtime supervisor sends queued messages as the agent becomes idle, for
 * every provider, whether or not this device is open. `view` comes from the
 * target's inspection; each change answers with the new queue at once.
 */
export function useServerMessageQueue(props: {
  /** Builds a path under the target's `/queue` route, or null without a target. */
  queuePath: ((suffix?: string, query?: string) => string) | null
  view: MessageQueueView | undefined
  refresh: () => unknown
  uploadScope?: 'global'
}) {
  const { queuePath } = props
  const [latest, setLatest] = useState<MessageQueueView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [files, setFiles] = useState<Map<string, File[]>>(() => new Map())
  const viewKey = JSON.stringify(props.view ?? null)
  // A newer inspection replaces the answer of the last change.
  useEffect(() => setLatest(null), [viewKey])
  const view = latest ?? props.view ?? EMPTY
  const pathKey = queuePath?.() ?? null

  const filesKey = view.messages
    .filter((message) => message.attachments.length)
    .map((message) => message.id)
    .join(',')
  const loading = useRef(new Set<string>())
  useEffect(() => {
    if (!queuePath || !pathKey) return
    view.messages.forEach((message) => {
      const key = `${pathKey}#${message.id}`
      if (!message.attachments.length || loading.current.has(key)) return
      const cached = loadedFiles.get(key)
      if (cached) {
        setFiles((current) => new Map(current).set(message.id, cached))
        return
      }
      loading.current.add(key)
      void loadQueuedFiles({ path: queuePath, message })
        .then((loaded) => {
          loadedFiles.set(key, loaded)
          setFiles((current) => new Map(current).set(message.id, loaded))
        })
        .catch(() => undefined)
    })
  }, [pathKey, filesKey])

  const messages = useMemo<ComposerQueuedMessage[]>(
    () =>
      view.messages.map((message) => ({
        id: message.id,
        text: message.text,
        files:
          files.get(message.id) ??
          message.attachments.map((file) => new File([], file.name)),
      })),
    [view, files],
  )

  const run = async (
    action: (path: (suffix?: string) => string) => Promise<unknown>,
  ): Promise<boolean> => {
    if (!queuePath) return false
    setError(null)
    try {
      const answer = queueResponseSchema.parse(await action(queuePath))
      setLatest({ messages: answer.messages, paused: answer.paused })
      void props.refresh()
      return true
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      // Another device may have changed the queue; show it as it is now.
      void props.refresh()
      return false
    }
  }

  return {
    messages,
    paused: view.paused,
    error,
    /** Queues a message; the server sends it at once when the agent is idle. */
    enqueue: async (message: {
      text: string
      files: File[]
      /** When it was written, for a message this device stored earlier. */
      queuedAt?: string
    }): Promise<boolean> =>
      run(async (path) => {
        const uploaded = await uploadChatAttachments({
          files: message.files,
          ...(props.uploadScope ? { scope: props.uploadScope } : {}),
        })
        return apiPost({
          path: path(),
          body: {
            message: message.text,
            attachments: uploaded.attachments,
            ...(message.queuedAt ? { queuedAt: message.queuedAt } : {}),
          },
        })
      }),
    update: (id: string, text: string) =>
      run((path) => apiPost({ path: path(`/${id}`), body: { message: text } })),
    remove: (id: string) => run((path) => apiDelete({ path: path(`/${id}`), body: {} })),
    /** Moves a message to the front and sends it as soon as the agent is idle. */
    sendNow: (id: string) =>
      run((path) => apiPost({ path: path(`/${id}/send`), body: {} })),
    /** Sends the queue again after Stop or a failed send. */
    resume: () => run((path) => apiPost({ path: path('/resume'), body: {} })),
  }
}

export type ServerMessageQueue = ReturnType<typeof useServerMessageQueue>
