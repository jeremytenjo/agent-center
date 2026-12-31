import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { resolveUserDataDirectory } from '../../../../../core/storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { conversationWorking } from '../../scheduling/conversationWorking/conversationWorking'

/** The longest one publish holds the lock, so a run that never ended stops blocking. */
export const PUBLISH_LOCK_MAX_MS = 2 * 60 * 60_000

const holderSchema = z.strictObject({
  /** The project folder whose server started the publish. */
  root: z.string().min(1),
  conversationId: z.string().min(1).max(200),
  contentId: z.string().min(1).max(200),
  startedAt: z.iso.datetime({ offset: true }),
})
export type PublishLockHolder = z.output<typeof holderSchema>

/**
 * One file for the whole Mac: every project's server reads it, because each
 * project runs its own server and agent-run publishes share the browser, the
 * file picker and the accounts.
 */
const lockFile = () =>
  join(resolveUserDataDirectory({}).userDataDirectory, 'content-publish-lock.json')

/**
 * The agent-run publish that holds the lock: its post conversation is still
 * working. Browser and desktop publishes (portfolio, X, Bluesky, dev.to) run
 * one at a time across every project; the next waits for this one to finish.
 */
export async function publishLockHolder(props: {
  now?: Date
}): Promise<{ holder: PublishLockHolder | null }> {
  const text = await readFile(lockFile(), 'utf8').catch(() => null)
  if (!text) return { holder: null }
  let holder: PublishLockHolder
  try {
    holder = holderSchema.parse(JSON.parse(text))
  } catch {
    return { holder: null }
  }
  const working = await conversationWorking({
    root: holder.root,
    conversationId: holder.conversationId,
    startedAt: holder.startedAt,
    now: props.now ?? new Date(),
    maxMs: PUBLISH_LOCK_MAX_MS,
  })
  return { holder: working ? holder : null }
}

/** Records the publish that now holds the lock. */
export async function takePublishLock(props: PublishLockHolder): Promise<void> {
  const file = lockFile()
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.${randomUUID()}.tmp`
  await writeFile(temporary, JSON.stringify(holderSchema.parse(props), null, 2) + '\n')
  await rename(temporary, file)
}
