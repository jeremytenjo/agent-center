import type { Tray } from 'electron'

import { anyComputerUse } from '../runningAgents/runningAgents'
import { trayCountTitle } from '../tray'

/**
 * The menu bar badge beside the Agent Center icon: the unread notification
 * count, led by the computer use icon while any agent is using computer use.
 * Computer use is checked every few seconds across the registered projects
 * and the Personal Assistant's global workspace.
 */
export function createTrayBadge(props: {
  tray: () => Tray | undefined
  appName: string
  roots: () => { name: string; path: string }[]
  intervalMs?: number
}): { setUnreadCount: (count: number) => void; dispose: () => void } {
  const state = { count: 0, computerUse: false }
  const render = () =>
    props.tray()?.setTitle(trayCountTitle(state), { fontType: 'monospacedDigit' })
  const check = () => {
    let next = false
    try {
      next = anyComputerUse({ roots: props.roots() })
    } catch {
      /* The badge is a hint; a failed check leaves it as it was. */
      return
    }
    if (next === state.computerUse) return
    state.computerUse = next
    render()
  }
  const timer = setInterval(check, props.intervalMs ?? 3000)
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
