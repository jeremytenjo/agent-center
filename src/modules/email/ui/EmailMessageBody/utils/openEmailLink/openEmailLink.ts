const EXTERNAL_HTTP_PROTOCOL = /^https?:/i
const DIRECT_SCHEME_PROTOCOL = /^(?:mailto|tel):/i

/**
 * Opens an external email link from the top-level document so links tapped
 * inside a sandboxed `srcdoc` iframe break out to the device's default browser
 * (including in standalone mobile PWAs) instead of being trapped or blocked by
 * the iframe context.
 */
export function openEmailLinkInBrowser(props: { url: string }): { handled: boolean } {
  const href = props.url.trim()
  if (!href || href.startsWith('#')) return { handled: false }

  const isHttp = EXTERNAL_HTTP_PROTOCOL.test(href)
  const isDirectScheme = !isHttp && DIRECT_SCHEME_PROTOCOL.test(href)
  if (!isHttp && !isDirectScheme) return { handled: false }

  const anchor = document.createElement('a')
  anchor.href = href
  if (isHttp) {
    anchor.target = '_blank'
    anchor.rel = 'noopener noreferrer'
  }
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  return { handled: true }
}
