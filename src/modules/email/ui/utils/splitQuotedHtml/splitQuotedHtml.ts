/**
 * Where mail clients start the quoted history of a reply: Gmail, Apple Mail,
 * Outlook, Yahoo, Thunderbird and Zimbra (Shaw webmail).
 */
const QUOTE_START_SELECTOR = [
  '.gmail_quote_container',
  '.gmail_quote',
  'blockquote[type="cite"]',
  '.yahoo_quoted',
  '#divRplyFwdMsg',
  '#appendonsend',
  '.moz-cite-prefix',
  'hr#zwchr',
  'div[name="messageReplySection"]',
].join(', ')

const MAX_CACHE = 200
const cache = new Map<string, { mainHtml: string; hasQuote: boolean }>()

const isBlank = (node: Node): boolean => {
  if (node.nodeType === Node.TEXT_NODE) return !node.textContent?.trim()
  if (node.nodeType !== Node.ELEMENT_NODE) return node.nodeType === Node.COMMENT_NODE
  const element = node as Element
  if (element.matches('img, video, table, iframe, object')) return false
  if (element.querySelector('img, video, table')) return false
  return !element.textContent?.trim()
}

/** Removes the empty lines and wrappers left at the end once the quote is cut. */
const trimTrailingBlanks = (body: HTMLElement): void => {
  for (let guard = 0; guard < 200; guard += 1) {
    let last: Node | null = body.lastChild
    while (
      last &&
      last.nodeType === Node.ELEMENT_NODE &&
      !isBlank(last) &&
      last.lastChild
    ) {
      last = last.lastChild
    }
    if (!last || last === body || !isBlank(last)) return
    last.parentNode?.removeChild(last)
  }
}

/**
 * Splits an HTML email into the new message and the quoted history after it,
 * so a reply shows only what its sender wrote. It cuts at the first quote
 * marker and everything after it in document order. A message that is only a
 * quote (a bare forward) is left whole.
 */
export function splitQuotedHtml(props: { html: string }): {
  mainHtml: string
  hasQuote: boolean
} {
  const cached = cache.get(props.html)
  if (cached) return cached
  const result = split(props.html)
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value as string)
  cache.set(props.html, result)
  return result
}

function split(html: string): { mainHtml: string; hasQuote: boolean } {
  const whole = { mainHtml: html, hasQuote: false }
  if (typeof DOMParser === 'undefined') return whole
  const doc = new DOMParser().parseFromString(html, 'text/html')
  let start: Element | null = doc.body.querySelector(QUOTE_START_SELECTOR)
  if (!start) return whole
  // Outlook draws a rule above its reply header; cut it with the header.
  const previous = start.previousElementSibling
  if (previous?.tagName === 'HR') start = previous

  let current: Node = start
  while (current !== doc.body && current.parentNode) {
    while (current.nextSibling) current.parentNode.removeChild(current.nextSibling)
    const parent: Node = current.parentNode
    if (current === start) parent.removeChild(current)
    current = parent
  }
  trimTrailingBlanks(doc.body)
  if (isBlank(doc.body)) return whole
  return { mainHtml: doc.documentElement.outerHTML, hasQuote: true }
}
