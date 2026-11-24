import { projectStorageKey } from '../projectStorage/projectStorage'
export const pendingWorkspaceBrowserUrlKey = 'agent-center-pending-browser-url'

/**
 * Asks the mounted workspace Browser panel to open a URL in a website tab.
 * The workspace dock calls `preventDefault()` when it handles the request.
 * Other routes cannot host the browser panel, so they hand the URL to the
 * workspace before navigating there. Callers keep their own fallback when the
 * URL was not handed off.
 */
export function openWorkspaceBrowser(props: { url: string }): { handled: boolean } {
  const event = new CustomEvent('workspace-open-browser-url', {
    detail: { url: props.url },
    cancelable: true,
  })
  window.dispatchEvent(event)
  if (event.defaultPrevented) return { handled: true }
  if (!window.agentCenterDesktop || window.location.hash.startsWith('#/workspace'))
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
