import { projectStorageKey } from '../../../../utils/project/projectStorage/projectStorage'
import { desktopBridge } from '../../../../utils/host/host/host'
import { readChatView, setChatView } from '../../../../utils/host/useChatView/useChatView'
export const pendingWorkspaceBrowserUrlKey = 'agent-center-pending-browser-url'

/**
 * Asks the mounted workspace Browser panel to open a URL in a website tab.
 * The workspace dock calls `preventDefault()` when it handles the request.
 * Other routes cannot host the browser panel, so they hand the URL to the
 * workspace before navigating there. Callers keep their own fallback when the
 * URL was not handed off.
 */
export function openWorkspaceBrowser(props: { url: string }): { handled: boolean } {
  const result = handOffToWorkspaceBrowser(props)
  // Chat View hides the workspace, so a tab opened there would never show.
  if (result.handled && readChatView()) setChatView(false)
  return result
}

function handOffToWorkspaceBrowser(props: { url: string }): { handled: boolean } {
  const event = new CustomEvent('workspace-open-browser-url', {
    detail: { url: props.url },
    cancelable: true,
  })
  window.dispatchEvent(event)
  if (event.defaultPrevented) return { handled: true }
  if (!desktopBridge() || window.location.hash.startsWith('#/workspace'))
    return { handled: false }
  try {
    window.sessionStorage.setItem(
      projectStorageKey({ key: pendingWorkspaceBrowserUrlKey }),
      props.url,
    )
  } catch {
    return { handled: false }
  }
  window.location.hash = '#/workspace'
  return { handled: true }
}

/**
 * Opens an HTTP(S) URL in the global Agent Center Browser page (`#/browser`).
 * Returns `{ handled: false }` outside the desktop app or for non-HTTP(S) links
 * (such as `mailto:`) so callers keep their default behavior.
 */
export function openGlobalBrowser(props: { url: string }): { handled: boolean } {
  if (!desktopBridge()) return { handled: false }
  let parsed: URL
  try {
    parsed = new URL(props.url)
  } catch {
    return { handled: false }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
    return { handled: false }
  const event = new CustomEvent('workspace-open-browser-url', {
    detail: { url: parsed.href },
    cancelable: true,
  })
  window.dispatchEvent(event)
  if (event.defaultPrevented) return { handled: true }
  try {
    window.sessionStorage.setItem(
      projectStorageKey({ key: pendingWorkspaceBrowserUrlKey }),
      parsed.href,
    )
  } catch {
    return { handled: false }
  }
  window.location.hash = '#/browser'
  return { handled: true }
}
