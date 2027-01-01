import { watch, type FSWatcher } from 'node:fs'
import { join, sep } from 'node:path'

import { MESSAGE_QUEUE_FILE } from '../agents/messageQueue/messageQueueStore/messageQueueStore'

// Folders whose churn no file view shows: git internals, installed packages,
// and Agent Center's own state. Agent worktrees are watched, since an agent's
// workspace shows its files.
const ignored = (path: string): boolean => {
  const parts = path.split(sep)
  if (parts.includes('.git') || parts.includes('node_modules')) return true
  if (parts[0] !== '.agent-center') return false
  if (parts[1] === 'conversations')
    return parts.length > 3 || (parts.length === 3 && !parts[2].endsWith('.json'))
  // The runtime supervisor's handoff change signal (see handoffChanges).
  if (parts[1] === 'handoffs') return parts.length !== 3 || parts[2] !== 'changes.json'
  // The server message queue, which every build and device shares.
  if (parts[1] === 'agent-runtime')
    return parts.length !== 3 || parts[2] !== MESSAGE_QUEUE_FILE
  return parts[1] !== 'worktrees' && parts[1] !== 'agent-types.json'
}

/**
 * Watches the project for files that change outside Agent Center (agents,
 * terminals, editors) and reports them in merged batches, paths relative to
 * the root. `structural` is true when a file or folder was created, removed,
 * or renamed, which changes a folder listing; otherwise only contents changed.
 */
export function createProjectFileWatcher(props: {
  root: string
  /**
   * Prepended to every reported path. The project's app data folder is watched
   * with `.agent-center`, the name its conversations, worktrees and handoff
   * signal had inside the project, so listeners match one set of paths.
   */
  prefix?: string
  onChange: (change: { paths: string[]; structural: boolean }) => void
  settleMs?: number
  maxWaitMs?: number
}): { close: () => void } {
  const settleMs = props.settleMs ?? 120
  const maxWaitMs = props.maxWaitMs ?? 1000
  const pending = new Set<string>()
  let structural = false
  let since = 0
  let timer: NodeJS.Timeout | null = null
  let watcher: FSWatcher | null = null
  const flush = (): void => {
    timer = null
    const paths = [...pending]
    pending.clear()
    const change = { paths, structural }
    structural = false
    if (paths.length > 0) props.onChange(change)
  }
  try {
    watcher = watch(props.root, { recursive: true }, (event, filename) => {
      if (!filename) return
      const path = props.prefix ? join(props.prefix, String(filename)) : String(filename)
      if (ignored(path)) return
      if (pending.size === 0) since = Date.now()
      pending.add(path.split(sep).join('/'))
      if (event === 'rename') structural = true
      if (timer) clearTimeout(timer)
      // Wait for writes to settle, but never longer than maxWaitMs, so a busy
      // agent's stream of writes still reaches the UI.
      timer = setTimeout(
        flush,
        Math.max(0, Math.min(settleMs, maxWaitMs - (Date.now() - since))),
      )
    })
    watcher.on('error', () => undefined)
  } catch {
    // A platform without recursive watching keeps the refresh-on-save behavior.
  }
  return {
    close: () => {
      watcher?.close()
      watcher = null
      if (timer) clearTimeout(timer)
      timer = null
      pending.clear()
    },
  }
}
