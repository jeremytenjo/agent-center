import { randomUUID } from 'node:crypto'
import { mkdir, stat, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { projectDataDirectory } from '../../../../core/storage/projectDataDirectory/projectDataDirectory'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  outboxDraftSchema,
  outboxItemSchema,
  type OutboxDraft,
  type OutboxItem,
  type outboxActionSchema,
} from '../../../../schemas/email.schema'
import {
  replyEmailThread,
  sendEmailMessage,
} from '../emailOperations/sendEmail/sendEmail'
import { readEmailSettings } from '../emailSettings/emailSettings'

type Status = OutboxItem['status']
type Context = {
  root: string
  changed: () => void
  deliver?: (draft: OutboxDraft) => Promise<unknown>
}
type Entry = { directory: string; item: OutboxItem; owner: number }
const folder = (root: string) =>
  join(projectDataDirectory({ root, legacy: false }), 'email-outbox')
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT'
const conflict = () =>
  new AgentCenterError({
    code: ERROR_CODES.conflict,
    message: 'This email has already changed. Check the outbox or Sent folder.',
  })
const timers = new Map<string, NodeJS.Timeout>()

// The state file is the claim. Only one process can rename the pending file,
// even when a timer, Send now and Undo all arrive together.
function stateFile(status: Status, pid: number) {
  return status === 'sending' ? 'sending-' + pid : status
}
async function transition(entry: Entry, status: Status) {
  const { directory, item } = entry
  try {
    await rename(
      join(directory, stateFile(item.status, entry.owner)),
      join(directory, stateFile(status, process.pid)),
    )
  } catch (error) {
    if (missing(error)) throw conflict()
    throw error
  }
  clearTimeout(timers.get(directory))
  timers.delete(directory)
  return { ...entry, owner: process.pid, item: { ...item, status } }
}

async function readEntry(root: string, id: string, retry = true): Promise<Entry | null> {
  const directory = join(folder(root), z.string().uuid().parse(id))
  try {
    const names = await readdir(directory)
    const file = names.find(
      (name) =>
        /^sending-\d+$/.test(name) ||
        outboxItemSchema.shape.status.safeParse(name).success,
    )
    if (!file) return null
    const status = file.startsWith('sending-') ? 'sending' : file
    const metadata = JSON.parse(await readFile(join(directory, file), 'utf8'))
    return {
      directory,
      item: outboxItemSchema.parse({ ...metadata, id, status }),
      owner:
        status === 'sending' ? Number(file.slice(8)) : z.number().parse(metadata.owner),
    }
  } catch (error) {
    // A claim can rename the marker between readdir and readFile.
    if (missing(error)) return retry ? readEntry(root, id, false) : null
    throw error
  }
}
async function readDraft(entry: Entry) {
  return outboxDraftSchema.parse(
    JSON.parse(await readFile(join(entry.directory, 'message.json'), 'utf8')),
  )
}

async function deliver(context: Context, entry: Entry) {
  const sending = await transition(entry, 'sending')
  try {
    const draft = await readDraft(entry)
    if (context.deliver) await context.deliver(draft)
    else if (draft.kind === 'reply')
      await replyEmailThread({
        root: context.root,
        threadId: draft.threadId,
        ...draft.input,
      })
    else await sendEmailMessage({ root: context.root, ...draft.input })
  } catch (error) {
    // Transport failures can occur after Gmail accepted a request. Never retry automatically.
    await transition(
      sending,
      error instanceof AgentCenterError && error.code !== ERROR_CODES.internal
        ? 'failed'
        : 'uncertain',
    )
    context.changed()
    return
  }
  await transition(sending, 'sent')
  context.changed()
  await rm(join(entry.directory, 'message.json'), { force: true })
  setTimeout(
    () =>
      void rm(entry.directory, { recursive: true, force: true }).catch(() => undefined),
    5000,
  ).unref()
}

function schedule(context: Context, entry: Entry) {
  if (timers.has(entry.directory)) return
  const timer = setTimeout(
    () => {
      timers.delete(entry.directory)
      void deliver(context, entry).catch((error) => {
        if (!(error instanceof AgentCenterError))
          console.error('Email outbox delivery failed', error)
      })
    },
    Math.max(0, entry.item.due - Date.now()),
  )
  timers.set(entry.directory, timer.unref())
}

export async function submitEmail(props: Context & { draft: OutboxDraft }) {
  const { settings } = await readEmailSettings(props)
  const seconds = settings.undoSendSeconds ?? 10
  const { draft } = props
  const id = randomUUID()
  const directory = join(folder(props.root), id)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  await writeFile(join(directory, 'message.json'), JSON.stringify(draft), { mode: 0o600 })
  const label =
    draft.kind === 'message'
      ? draft.input.subject
      : 'Reply to ' + (draft.input.reviewedTarget?.to ?? draft.input.to ?? 'thread')
  const item: OutboxItem = {
    id,
    label: label.slice(0, 120),
    due: Date.now() + seconds * 1000,
    seconds,
    status: 'pending',
  }
  const entry = { directory, item, owner: process.pid }
  await writeFile(
    join(directory, 'temp'),
    JSON.stringify({ ...item, owner: process.pid }),
    { mode: 0o600 },
  )
  await rename(join(directory, 'temp'), join(directory, 'pending'))
  schedule(
    {
      root: props.root,
      changed: props.changed,
      ...(props.deliver ? { deliver: props.deliver } : {}),
    },
    entry,
  )
  return { queued: item }
}

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function recover(context: Context, id: string) {
  const entry = await readEntry(context.root, id)
  if (!entry) return null
  const { item, owner, directory } = entry
  if (item.status === 'sent') {
    if (Date.now() - (await stat(join(directory, 'sent'))).ctimeMs > 5000) {
      await rm(directory, { recursive: true, force: true })
      return null
    }
  }
  if (item.status === 'pending' && !timers.has(directory)) {
    if (item.due > Date.now()) schedule(context, entry)
    else if (!alive(owner) || Date.now() - item.due > 5000)
      return (await transition(entry, 'overdue')).item
  }
  if (item.status === 'sending' && !alive(owner))
    return (await transition(entry, 'uncertain')).item
  return item
}

export async function listOutbox(props: Context) {
  const ids = await readdir(folder(props.root)).catch((error) => {
    if (missing(error)) return []
    throw error
  })
  const items = await Promise.all(
    ids
      .filter((id) => z.string().uuid().safeParse(id).success)
      .map(async (id) => {
        try {
          return await recover(props, id)
        } catch (error) {
          if (missing(error) || error instanceof AgentCenterError) return null
          throw error
        }
      }),
  )
  return { items: items.filter((item) => item !== null).sort((a, b) => a.due - b.due) }
}

export async function actOnOutbox(props: Context & z.infer<typeof outboxActionSchema>) {
  let entry = await readEntry(props.root, props.id)
  if (!entry) throw conflict()
  if (props.action === 'send' || props.action === 'undo') {
    if (entry.item.status !== 'pending' || Date.now() >= entry.item.due) throw conflict()
    if (props.action === 'send') {
      await deliver(props, entry)
      return {}
    }
    entry = await transition(entry, 'draft')
  }
  if (!['draft', 'failed', 'uncertain', 'overdue'].includes(entry.item.status))
    throw conflict()
  if (props.action === 'discard') {
    await rm(entry.directory, { recursive: true, force: true })
    return {}
  }
  return { draft: await readDraft(entry) }
}
