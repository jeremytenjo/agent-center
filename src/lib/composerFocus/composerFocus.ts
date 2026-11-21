/** Ask the open chat to put the caret in its composer. */
export const composerFocusEvent = 'fm:focus-composer'

/**
 * Ask again on the next tick so the request lands after the chat mounts or the
 * selection changes, instead of racing the render that opens it.
 */
export function requestComposerFocus(): void {
  if (typeof window === 'undefined') return
  window.setTimeout(() => window.dispatchEvent(new Event(composerFocusEvent)), 0)
}
