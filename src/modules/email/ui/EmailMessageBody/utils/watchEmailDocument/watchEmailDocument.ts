import { openGlobalBrowser } from '../../../../../workspace/lib/workspaceBrowser/workspaceBrowser'
import { openEmailLinkInBrowser } from '../openEmailLink/openEmailLink'

/**
 * Watches a rendered email document: reports every change that can alter its
 * height, and opens its links in the in-app browser.
 */
export function watchEmailDocument(props: {
  doc: Document
  body: HTMLElement
  onChange: () => void
}): { stop: () => void } {
  const { doc } = props
  const cleanups: (() => void)[] = []
  // Input inside an iframe does not bubble to the surrounding thread.
  const onInput = (): void => {
    doc.defaultView?.frameElement?.dispatchEvent(
      new Event('email-reader-input', { bubbles: true }),
    )
  }
  const inputEvents = ['wheel', 'touchmove', 'keydown'] as const
  inputEvents.forEach((name) => doc.addEventListener(name, onInput, { passive: true }))
  cleanups.push(() =>
    inputEvents.forEach((name) => doc.removeEventListener(name, onInput)),
  )

  if (typeof ResizeObserver !== 'undefined') {
    const resizeObserver = new ResizeObserver(props.onChange)
    resizeObserver.observe(props.body)
    cleanups.push(() => resizeObserver.disconnect())
  }

  // Subresource load/error events do not bubble, so capture them on the document
  // to re-measure as images finish loading (including ones parsed after attach).
  doc.addEventListener('load', props.onChange, true)
  doc.addEventListener('error', props.onChange, true)
  cleanups.push(() => {
    doc.removeEventListener('load', props.onChange, true)
    doc.removeEventListener('error', props.onChange, true)
  })

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', props.onChange)
    cleanups.push(() => doc.removeEventListener('DOMContentLoaded', props.onChange))
  }

  if (doc.fonts?.ready) {
    void doc.fonts.ready.then(props.onChange)
  }

  const onClick = (event: MouseEvent): void => {
    if (event.defaultPrevented || event.button !== 0) return
    const target = event.target as {
      closest?: (selector: string) => Element | null
      parentElement?: Element | null
    } | null
    const anchor =
      target?.closest?.('a[href]') ?? target?.parentElement?.closest?.('a[href]')
    if (!anchor) return
    const href = anchor.getAttribute('href')?.trim()
    if (!href) return
    if (
      openGlobalBrowser({ url: href }).handled ||
      openEmailLinkInBrowser({ url: href }).handled
    ) {
      event.preventDefault()
      event.stopPropagation()
    }
  }
  doc.addEventListener('click', onClick)
  cleanups.push(() => doc.removeEventListener('click', onClick))

  const rafId = window.requestAnimationFrame(props.onChange)
  cleanups.push(() => window.cancelAnimationFrame(rafId))

  return { stop: () => cleanups.forEach((fn) => fn()) }
}
