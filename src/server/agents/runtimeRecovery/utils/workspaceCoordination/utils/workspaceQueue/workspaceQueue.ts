import { projectDataDirectory } from '../../../../../../../core/storage/projectDataDirectory/projectDataDirectory'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export type QueuedWorkspaceTurn = {
  id: string
  conversationId: string
  workspaceKey: string
  message: string
  attachments?: { name: string; data: string }[]
  queuedAt: string
  reason: string
  /** The conversation holding the checkout when this turn last checked. */
  blockedByConversationId?: string
}

const QUEUE_FILE = 'workspace-queue.json'
const MAX_QUEUED_TURNS = 100

const queuePathFor = (root: string): string =>
  join(projectDataDirectory({ root: root }), 'agent-runtime', QUEUE_FILE)

export async function readWorkspaceQueue(props: {
  root: string
}): Promise<{ entries: QueuedWorkspaceTurn[] }> {
  try {
    const raw = await readFile(queuePathFor(props.root), 'utf8')
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return { entries: [] }
    const entries = parsed.filter(
      (item): item is QueuedWorkspaceTurn =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as QueuedWorkspaceTurn).id === 'string' &&
        typeof (item as QueuedWorkspaceTurn).conversationId === 'string' &&
        typeof (item as QueuedWorkspaceTurn).workspaceKey === 'string' &&
        typeof (item as QueuedWorkspaceTurn).message === 'string',
    )
    return { entries }
  } catch {
    return { entries: [] }
  }
}

export async function writeWorkspaceQueue(props: {
  root: string
  entries: QueuedWorkspaceTurn[]
}): Promise<void> {
  const target = queuePathFor(props.root)
  await mkdir(dirname(target), { recursive: true, mode: 0o700 })
  const temp = `${target}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(temp, JSON.stringify(props.entries.slice(-MAX_QUEUED_TURNS), null, 2), {
    mode: 0o600,
  })
  await rename(temp, target)
}

export async function enqueueWorkspaceTurn(props: {
  root: string
  entry: Omit<QueuedWorkspaceTurn, 'id' | 'queuedAt'>
}): Promise<{ queued: QueuedWorkspaceTurn; count: number }> {
  const { entries } = await readWorkspaceQueue({ root: props.root })
  const queued: QueuedWorkspaceTurn = {
    ...props.entry,
    id: randomUUID(),
    queuedAt: new Date().toISOString(),
  }
  const next = [...entries, queued]
  await writeWorkspaceQueue({ root: props.root, entries: next })
  return {
    queued,
    count: next.filter((item) => item.conversationId === props.entry.conversationId)
      .length,
  }
}

export async function removeQueuedTurnsForConversation(props: {
  root: string
  conversationId: string
}): Promise<{ removed: number }> {
  const { entries } = await readWorkspaceQueue({ root: props.root })
  const next = entries.filter((item) => item.conversationId !== props.conversationId)
  const removed = entries.length - next.length
  if (removed > 0) await writeWorkspaceQueue({ root: props.root, entries: next })
  return { removed }
}

export async function waitingInfoForConversation(props: {
  root: string
  conversationId: string
}): Promise<{
  waitingReason: string | null
  waitingOnConversationId: string | null
  queuedCount: number
}> {
  const { entries } = await readWorkspaceQueue({ root: props.root })
  const mine = entries.filter((item) => item.conversationId === props.conversationId)
  return {
    waitingReason: mine[0]?.reason ?? null,
    waitingOnConversationId: mine[0]?.blockedByConversationId ?? null,
    queuedCount: mine.length,
  }
}
