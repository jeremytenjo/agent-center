import type { TabDebuggerWebContents } from './createTabDebugger/createTabDebugger'

export type BrowserControlRect = {
  x: number
  y: number
  width: number
  height: number
}

export type BrowserControlImage = {
  toPNG: () => Buffer
  getSize: () => { width: number; height: number }
}

export type BrowserControlWebContents = TabDebuggerWebContents & {
  getURL: () => string
  getTitle: () => string
  /** Whether a page load is still in progress. */
  isLoading?: () => boolean
  loadURL: (url: string) => Promise<void>
  reload: () => void
  close: () => void
  capturePage: () => Promise<BrowserControlImage>
  navigationHistory: {
    canGoBack: () => boolean
    canGoForward: () => boolean
    goBack: () => void
    goForward: () => void
  }
  once: (event: string, listener: (...args: unknown[]) => void) => void
}

export type BrowserControlView = {
  getBounds: () => BrowserControlRect
  getVisible: () => boolean
  webContents: BrowserControlWebContents
}

export type BrowserControlWindow = {
  views: Map<string, BrowserControlView>
  isDestroyed: () => boolean
  /** Opens a new Browser panel tab at `url` and resolves with its tab id once the panel shows it. */
  openTab?: (props: { url: string }) => Promise<{ tabId: string }>
  /** Reveals and activates a Browser panel tab so it has visible bounds. */
  focusTab?: (props: {
    tabId: string
  }) => Promise<{ visible: boolean; bounds: BrowserControlRect }>
  /** Called each time an agent acts on a tab, so the panel can show it is being driven. */
  onAgentAction?: (props: { tabId: string }) => void
}

export type BrowserTabInfo = {
  id: string
  url: string
  title: string
  visible: boolean
  bounds: BrowserControlRect
  /** `own`: this agent opened it. `shared`: the user opened it. */
  access: 'own' | 'shared'
  current: boolean
}
