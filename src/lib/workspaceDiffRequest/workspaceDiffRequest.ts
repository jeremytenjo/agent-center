const eventName = 'workspace-open-diff'

/**
 * Asks the project workspace on screen to show a changed file's diff in its
 * Source Code tab. Returns false when no workspace took the request, such as
 * a chat outside a project, so the caller can show the diff another way.
 */
export function requestWorkspaceDiff(path: string): boolean {
  const event = new CustomEvent<string>(eventName, { detail: path, cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

/** Lets the project workspace take diff requests; returns the unsubscribe. */
export function onWorkspaceDiffRequest(handler: (path: string) => void): () => void {
  const listener = (event: Event): void => {
    const path = (event as CustomEvent<unknown>).detail
    if (typeof path !== 'string' || !path) return
    event.preventDefault()
    handler(path)
  }
  window.addEventListener(eventName, listener)
  return () => window.removeEventListener(eventName, listener)
}
