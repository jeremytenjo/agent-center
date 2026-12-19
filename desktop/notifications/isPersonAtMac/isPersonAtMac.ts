import { BrowserWindow, powerMonitor } from 'electron'

/** Seconds without input after which a focused window no longer means the person is at the Mac. */
export const AWAY_AFTER_IDLE_SECONDS = 120

/**
 * Shared presence policy for both Mac banners and Phone pushes: the person is
 * considered at the Mac only when an Agent Center window has focus and the Mac
 * has had input within the idle threshold.
 */
export function isPersonAtMac(props?: {
  hasFocusedWindow?: boolean
  idleSeconds?: number
}): { atMac: boolean } {
  const focused = props?.hasFocusedWindow ?? BrowserWindow.getFocusedWindow() !== null
  const idle = props?.idleSeconds ?? powerMonitor.getSystemIdleTime()
  return { atMac: focused && idle < AWAY_AFTER_IDLE_SECONDS }
}
