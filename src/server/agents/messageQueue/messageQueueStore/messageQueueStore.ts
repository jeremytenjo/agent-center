import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'

import { projectDataDirectory } from '../../../../core/storage/projectDataDirectory/projectDataDirectory'
import { stagedAttachmentsDirectory } from '../../attachments/attachments'

/**
 * Who a queued message is for. Every provider runtime (DSH, Codex, Claude,
 * Antigravity) sits behind one of these, so the queue never depends on one.
 */
export const messageQueueTargetSchema = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('conversation'), conversationId: z.string().min(1) })
    .strict(),
  z
    .object({
      kind: z.literal('featureAgent'),
      featureId: z.string().min(1),
      agentId: z.string().min(1),
    })
    .strict(),
])

export type MessageQueueTarget = z.infer<typeof messageQueueTargetSchema>

const queuedAttachmentSchema = z
  .object({
    name: z.string().min(1).max(255),
    uploadId: z.string().regex(/^[a-f0-9-]{36}$/),
  })
  .strict()

export type QueuedAttachment = z.infer<typeof queuedAttachmentSchema>

const queuedMessageSchema = z.object({
  id: z.string().min(1),
  text: z.string(),
  attachments: z.array(queuedAttachmentSchema),
  queuedAt: z.string(),
})

export type QueuedMessage = z.infer<typeof queuedMessageSchema>

const targetQueueSchema = z.object({
  target: messageQueueTargetSchema,
  messages: z.array(queuedMessageSchema),
  /** Set by Stop or a send that failed; queueing or Send all clears it. */
  paused: z.object({ reason: z.string(), at: z.string() }).nullable().default(null),
})

export type TargetQueue = z.infer<typeof targetQueueSchema>

const storeSchema = z.object({
  version: z.literal(1),
  queues: z.record(z.string(), targetQueueSchema),
})

type Store = z.infer<typeof storeSchema>

/** What clients see: attachment names without the staged upload ids. */
export type MessageQueueView = {
  messages: { id: string; text: string; attachments: { name: string }[] }[]
  paused: { reason: string } | null
}

const MAX_MESSAGES_PER_TARGET = 50

export const messageQueueKey = (target: MessageQueueTarget): string =>
  target.kind === 'conversation'
    ? `conversation/${target.conversationId}`
    : `feature/${target.featureId}/${target.agentId}`

/** The queue's file in `<project data>/agent-runtime/`; servers watch it to announce changes. */
export const MESSAGE_QUEUE_FILE = 'message-queue.json'

const storePath = (root: string): string =>
  join(projectDataDirectory({ root }), 'agent-runtime', MESSAGE_QUEUE_FILE)

export async function readMessageQueueStore(props: { root: string }): Promise<Store> {
  try {
    const parsed = storeSchema.safeParse(
      JSON.parse(await readFile(storePath(props.root), 'utf8')),
    )
    if (parsed.success) return parsed.data
  } catch {
    // A missing or unreadable file is an empty queue.
  }
  return { version: 1, queues: {} }
}

async function writeStore(props: { root: string; store: Store }): Promise<void> {
  const target = storePath(props.root)
  await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  const temp = `${target}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(temp, JSON.stringify(props.store, null, 2), { mode: 0o600 })
  await rename(temp, target)
}

export function messageQueueView(queue: TargetQueue | undefined): MessageQueueView {
  return {
    messages: (queue?.messages ?? []).map((message) => ({
      id: message.id,
      text: message.text,
      attachments: message.attachments.map((file) => ({ name: file.name })),
    })),
    paused: queue?.paused ? { reason: queue.paused.reason } : null,
  }
}

/** Deletes staged uploads that no queued message will send. */
export async function discardQueuedAttachments(props: {
  root: string
  messages: QueuedMessage[]
}): Promise<void> {
  const directory = stagedAttachmentsDirectory({ root: props.root })
  await Promise.all(
    props.messages
      .flatMap((message) => message.attachments)
      .map((file) => rm(join(directory, file.uploadId), { force: true }).catch(() => {})),
  )
}

/**
 * Reads, changes and writes one target's queue. The caller serializes calls
 * (the runtime supervisor owns the file), so this never merges concurrent writes.
 */
export async function updateTargetQueue<T>(props: {
  root: string
  target: MessageQueueTarget
  change: (queue: TargetQueue) => { queue: TargetQueue; result: T }
}): Promise<{ queue: TargetQueue; result: T }> {
  const store = await readMessageQueueStore({ root: props.root })
  const key = messageQueueKey(props.target)
  const current = store.queues[key] ?? {
    target: props.target,
    messages: [],
    paused: null,
  }
  const { queue, result } = props.change(current)
  if (queue.messages.length > MAX_MESSAGES_PER_TARGET)
    throw new Error(
      `A conversation can hold at most ${MAX_MESSAGES_PER_TARGET} queued messages.`,
    )
  if (queue.messages.length === 0 && !queue.paused) delete store.queues[key]
  else store.queues[key] = queue
  await writeStore({ root: props.root, store })
  return { queue, result }
}

export function newQueuedMessage(props: {
  text: string
  attachments: QueuedAttachment[]
}): QueuedMessage {
  return {
    id: randomUUID(),
    text: props.text,
    attachments: props.attachments,
    queuedAt: new Date().toISOString(),
  }
}
