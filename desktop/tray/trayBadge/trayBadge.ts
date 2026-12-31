import type { Tray } from 'electron'

import { readPostingQueue } from '../postingQueue/postingQueue'
import { anyComputerUse } from '../runningAgents/runningAgents'
import { trayCountTitle } from '../tray'

/**
 * The menu bar badge beside the Agent Center icon: the unread notification
 * count, led by the computer use icon while any agent is using computer use
 * and by the outbox with the number of queued posts while scheduled posts are
 * published. Both are checked every few seconds across the registered
 * projects (and, for computer use, the Personal Assistant's global workspace).
 */
export function createTrayBadge(props: {
  tray: () => Tray | undefined
  appName: string
  roots: () => { name: string; path: string }[]
  intervalMs?: number
}): { setUnreadCount: (count: number) => void; dispose: () => void } {
  const state: {
    count: number
    computerUse: boolean
    posting?: { queued: number }
  } = { count: 0, computerUse: false }
  const render = () =>
    props.tray()?.setTitle(trayCountTitle(state), { fontType: 'monospacedDigit' })
  let checking = false
  const check = async () => {
    if (checking) return
    checking = true
    try {
      const roots = props.roots()
      const computerUse = anyComputerUse({ roots })
      const { queue } = await readPostingQueue({
        directories: roots.map((root) => root.path),
      })
      const posting = queue ? { queued: queue.queued } : undefined
      if (computerUse === state.computerUse && posting?.queued === state.posting?.queued)
        return
      state.computerUse = computerUse
      state.posting = posting
      render()
    } catch {
      /* The badge is a hint; a failed check leaves it as it was. */
    } finally {
      checking = false
    }
  }
  const timer = setInterval(() => void check(), props.intervalMs ?? 3000)
  timer.unref?.()
  return {
    setUnreadCount: (count) => {
      state.count = count
      render()
      props
        .tray()
        ?.setToolTip(
          count > 0
            ? `${props.appName} · ${count} unread notification${count === 1 ? '' : 's'}`
            : props.appName,
        )
    },
    dispose: () => clearInterval(timer),
  }
}
