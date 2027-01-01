import { readPortfolioSchedule } from '../../../../core/publishing/portfolioSchedule/portfolioSchedule'
import { publishLockHolder } from '../../../../core/publishing/publishLock/publishLock'

const WAKEUP_POLL_MS = 2_000
const MAX_WATCH_MS = 2 * 60 * 60_000
const watchers = new Map<string, NodeJS.Timeout>()

/**
 * Watches the active browser publish lock while other due posts are waiting
 * in the schedule, and invokes `onReady` as soon as the lock clears instead of
 * waiting up to 30 seconds for the next desktop scheduler tick.
 */
export async function watchPublishWakeup(props: {
  repositoryRoot: string
  onReady: () => Promise<void>
}): Promise<void> {
  const { repositoryRoot, onReady } = props
  if (watchers.has(repositoryRoot)) return
  const { items } = await readPortfolioSchedule({ repositoryRoot }).catch(() => ({
    items: [],
  }))
  const now = Date.now()
  const hasWaiting = items.some(
    (item) => item.status === 'scheduled' && Date.parse(item.scheduledAt) <= now,
  )
  if (!hasWaiting) return

  const startedAt = Date.now()
  const stop = () => {
    const existing = watchers.get(repositoryRoot)
    if (existing) clearInterval(existing)
    watchers.delete(repositoryRoot)
  }

  const timer = setInterval(() => {
    if (Date.now() - startedAt > MAX_WATCH_MS) {
      stop()
      return
    }
    void publishLockHolder({})
      .then(async ({ holder }) => {
        if (holder) return
        stop()
        await onReady().catch(() => undefined)
      })
      .catch(() => undefined)
  }, WAKEUP_POLL_MS)
  timer.unref?.()
  watchers.set(repositoryRoot, timer)
}
