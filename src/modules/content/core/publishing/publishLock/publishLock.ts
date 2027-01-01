import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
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
 * Resource-scoped lock file for the whole Mac: every project's server reads
 * it, because each project runs its own server. The default scope (`browser`)
 * uses `content-publish-lock.json` for browser-driven sends, while independent
 * resources (such as a portfolio git repository) use their own lock file so
 * they never block browser or API sends.
 */
const lockFile = (scope?: string) => {
  const dir = resolveUserDataDirectory({}).userDataDirectory
  if (!scope || scope === 'browser') return join(dir, 'content-publish-lock.json')
  const digest = createHash('sha256').update(scope).digest('hex').slice(0, 16)
  return join(dir, `content-publish-lock-${digest}.json`)
}

/**
 * The publish that holds the lock for a scope: for agent runs its post
 * conversation is still working; for direct runs (`conversationId` starting
 * with `direct:`) it stays held until released or `maxMs` elapses.
 */
export async function publishLockHolder(props: {
  now?: Date
  scope?: string
}): Promise<{ holder: PublishLockHolder | null }> {
  const text = await readFile(lockFile(props.scope), 'utf8').catch(() => null)
  if (!text) return { holder: null }
  let holder: PublishLockHolder
  try {
    holder = holderSchema.parse(JSON.parse(text))
  } catch {
    return { holder: null }
  }
  const now = props.now ?? new Date()
  if (holder.conversationId.startsWith('direct:')) {
    const alive = now.getTime() - Date.parse(holder.startedAt) <= 15 * 60_000
    return { holder: alive ? holder : null }
  }
  const working = await conversationWorking({
    root: holder.root,
    conversationId: holder.conversationId,
    startedAt: holder.startedAt,
    now,
    maxMs: PUBLISH_LOCK_MAX_MS,
  })
  return { holder: working ? holder : null }
}

/** Records the publish that now holds the lock for a scope. */
export async function takePublishLock(
  props: PublishLockHolder & { scope?: string },
): Promise<void> {
  const { scope, ...holder } = props
  const file = lockFile(scope)
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.${randomUUID()}.tmp`
  await writeFile(temporary, JSON.stringify(holderSchema.parse(holder), null, 2) + '\n')
  await rename(temporary, file)
}

/** Releases a lock file early once a direct or finished publish completes. */
export async function releasePublishLock(
  props: {
    scope?: string
    conversationId?: string
  } = {},
): Promise<void> {
  const file = lockFile(props.scope)
  if (props.conversationId) {
    const text = await readFile(file, 'utf8').catch(() => null)
    if (!text) return
    try {
      const holder = holderSchema.parse(JSON.parse(text))
      if (holder.conversationId !== props.conversationId) return
    } catch {
      // Corrupt lock file: remove it.
    }
  }
  await rm(file, { force: true }).catch(() => undefined)
}
