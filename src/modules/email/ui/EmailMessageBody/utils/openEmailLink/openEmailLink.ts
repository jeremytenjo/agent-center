const EXTERNAL_HTTP_PROTOCOL = /^https?:/i
const DIRECT_SCHEME_PROTOCOL = /^(?:mailto|tel):/i
const IOS_DEVICE = /iPhone|iPad|iPod/

/**
 * Whether the app runs as an iOS home screen web app. There, `target="_blank"`
 * links open in an in-app Safari sheet instead of Safari itself.
 */
export function isIosStandaloneWebApp(): boolean {
  if (typeof navigator === 'undefined') return false
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone
  return standalone === true && IOS_DEVICE.test(navigator.userAgent ?? '')
}

/**
 * The URL that opens an http(s) link in Safari itself: iOS (17 and later) hands
 * `x-safari-https://` URLs to Safari, so a home screen web app leaves its
 * in-app sheet behind. Other environments get the link unchanged.
 */
export function safariExternalUrl(props: { url: string }): string {
  if (!EXTERNAL_HTTP_PROTOCOL.test(props.url) || !isIosStandaloneWebApp()) {
    return props.url
  }
  return `x-safari-${props.url}`
}

/**
 * Opens an external email link from the top-level document so links tapped
 * inside a sandboxed `srcdoc` iframe break out to the device's default browser
 * instead of being trapped or blocked by the iframe context. In an iOS home
 * screen web app, http(s) links open in Safari itself rather than an in-app sheet.
 */
export function openEmailLinkInBrowser(props: { url: string }): { handled: boolean } {
  const href = props.url.trim()
  if (!href || href.startsWith('#')) return { handled: false }

  const isHttp = EXTERNAL_HTTP_PROTOCOL.test(href)
  const isDirectScheme = !isHttp && DIRECT_SCHEME_PROTOCOL.test(href)
  if (!isHttp && !isDirectScheme) return { handled: false }

  const anchor = document.createElement('a')
  const safariUrl = isHttp ? safariExternalUrl({ url: href }) : href
  anchor.href = safariUrl
  if (isHttp && safariUrl === href) {
    anchor.target = '_blank'
    anchor.rel = 'noopener noreferrer'
  }
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  return { handled: true }
}
