/**
 * Where the UI runs. `desktop` is an Agent Center window, with the Electron
 * bridge (`window.agentCenterDesktop`); `web` is any browser, including a
 * paired phone through the phone gateway. Read the bridge only through
 * `desktopBridge()`, so the same components run in both.
 */
export type HostKind = 'desktop' | 'web'

export type DesktopBridge = NonNullable<Window['agentCenterDesktop']>

/** The Electron bridge, or undefined outside the desktop app. Read it at call time. */
export function desktopBridge(): DesktopBridge | undefined {
  return typeof window === 'undefined' ? undefined : window.agentCenterDesktop
}

export function hostKind(): HostKind {
  return desktopBridge() ? 'desktop' : 'web'
}
