import { nativeImage, Tray } from 'electron'

import type { AgentCenterBuild } from '../buildIdentity/buildIdentity'
import { readHostView, type HostUpdatePhase } from '../hostUpdater/hostUpdater'
import { promoteIconBitmap } from './promoteIcon/promoteIcon'
import { promoteTrayState } from './promoteTrayState/promoteTrayState'

/**
 * Shows a Promote item in the macOS menu bar while Agent Center Preview has
 * something to promote, and removes it otherwise. It polls the host view like
 * the title bar's Promote button; clicking it opens the same review. Agent
 * Center itself, and other platforms, get no item.
 */
export function startPromoteTray(props: {
  host: {
    build: AgentCenterBuild
    home: string
    userData: string
    phase: () => HostUpdatePhase
  }
  open: () => void
  intervalMs?: number
}): { stop: () => void } {
  if (props.host.build !== 'dev' || process.platform !== 'darwin')
    return { stop: () => undefined }
  let tray: Tray | null = null
  let stopped = false
  let running = false
  const refresh = async (): Promise<void> => {
    if (running || stopped) return
    running = true
    try {
      const view = await readHostView({
        build: props.host.build,
        home: props.host.home,
        userData: props.host.userData,
        // Promotion does not depend on a project; the projects screen stands in.
        target: { project: '', projectsScreen: true },
        update: props.host.phase(),
      }).catch(() => undefined)
      if (stopped) return
      const state = promoteTrayState({ view })
      if (!state.visible) {
        tray?.destroy()
        tray = null
        return
      }
      if (!tray) {
        const { bitmap, size } = promoteIconBitmap()
        const icon = nativeImage.createFromBitmap(bitmap, {
          width: size,
          height: size,
          scaleFactor: 2,
        })
        icon.setTemplateImage(true)
        tray = new Tray(icon)
        tray.on('click', props.open)
      }
      tray.setTitle(state.title)
      tray.setToolTip(state.tooltip)
    } finally {
      running = false
    }
  }
  void refresh()
  const timer = setInterval(() => void refresh(), props.intervalMs ?? 8_000)
  return {
    stop: () => {
      stopped = true
      clearInterval(timer)
      tray?.destroy()
      tray = null
    },
  }
}
