import { useEffect, useRef } from 'react'

/**
 * The web page a click should open in the Agent Center browser: a plain click
 * on an http(s) link to another site that would open a new tab or window.
 * Links to the app's own server (attachments, media) keep their behavior, and
 * so do modified clicks (⌘-click, Shift-click) and links a handler already took.
 */
export function agentCenterBrowserUrl(props: {
  event: Pick<
    MouseEvent,
    'defaultPrevented' | 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'
  >
  target: EventTarget | null
  origin: string
}): string | null {
  const { event } = props
  if (event.defaultPrevented || event.button !== 0) return null
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null
  const anchor =
    props.target instanceof Element
      ? props.target.closest<HTMLAnchorElement>('a[href]')
      : null
  if (!anchor || anchor.target !== '_blank' || anchor.hasAttribute('download'))
    return null
  let url: URL
  try {
    url = new URL(anchor.href)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.origin === props.origin) return null
  return url.href
}

/**
 * Opens links that would leave for the system browser or a bare window in the
 * Agent Center browser instead. Each shell passes the browser it has: the
 * workspace Browser panel in a project, the Browser page elsewhere. The opener
 * declines outside the desktop app, where links keep their default.
 */
export function useAgentCenterBrowserLinks(props: {
  open: (input: { url: string }) => { handled: boolean }
}): void {
  const open = useRef(props.open)
  open.current = props.open
  useEffect(() => {
    // Bubble phase on the document: per-link handlers run first and win.
    const onClick = (event: MouseEvent): void => {
      const url = agentCenterBrowserUrl({
        event,
        target: event.target,
        origin: window.location.origin,
      })
      if (url && open.current({ url }).handled) event.preventDefault()
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])
}
