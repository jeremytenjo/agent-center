import DOMPurify from 'dompurify'

const FORBID_TAGS = [
  'script',
  'iframe',
  'object',
  'embed',
  'applet',
  'form',
  'input',
  'textarea',
  'select',
  'button',
  'base',
  'meta',
  'link',
]

const FORBID_ATTR = [
  'onerror',
  'onload',
  'onclick',
  'onmouseover',
  'onfocus',
  'onblur',
  'formaction',
]

const SAFE_LINK_PROTOCOL = /^(https?:|mailto:|tel:|#)/i

let hooksRegistered = false

const ensureHooks = (): void => {
  if (hooksRegistered) return
  hooksRegistered = true
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName === 'A') {
      const href = node.getAttribute('href')?.trim() ?? ''
      if (href && !SAFE_LINK_PROTOCOL.test(href)) {
        node.removeAttribute('href')
      } else if (href && !href.startsWith('#')) {
        node.setAttribute('target', '_blank')
        node.setAttribute('rel', 'noopener noreferrer')
      }
    }
  })
}

const stripUnsafeStyleRules = (html: string): string =>
  html.replace(
    /<style\b([^>]*)>([\s\S]*?)<\/style>/gi,
    (_match, attrs: string, css: string) => {
      const cleaned = css
        .replace(/@import\b[^;]+;?/gi, '')
        .replace(/expression\s*\([^)]*\)/gi, '')
        .replace(/javascript\s*:/gi, '')
      return `<style${attrs}>${cleaned}</style>`
    },
  )

const SAFE_COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]{3,20})$/i

/**
 * Reads the background color an email sets on its `<body>` (the `bgcolor`
 * attribute or an inline `background`/`background-color`), which sanitizing
 * with `FORCE_BODY` would otherwise drop. Only plain color values are kept.
 */
export function extractEmailBodyBackground(props: { html: string }): {
  background?: string
} {
  const attrs = /<body\b([^>]*)>/i.exec(props.html)?.[1]
  if (!attrs) return {}
  const bgcolor = /\bbgcolor\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]
  const style = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs)
  const styleColor = /(?:^|;)\s*background(?:-color)?\s*:\s*([^;!]+)/i
    .exec(style?.[1] ?? style?.[2] ?? '')?.[1]
    ?.trim()
  const candidate = styleColor ?? bgcolor
  if (!candidate || !SAFE_COLOR.test(candidate)) return {}
  if (/^(transparent|inherit|initial|unset|none)$/i.test(candidate)) return {}
  return { background: candidate }
}

/**
 * Sanitizes untrusted email HTML with DOMPurify while preserving safe
 * email layout markup and stylesheets for rendering inside a sandboxed iframe.
 */
export function sanitizeEmailHtml(props: { html: string }): {
  html: string
  bodyBackground?: string
} {
  const trimmed = props.html.trim()
  if (!trimmed) return { html: '' }

  ensureHooks()

  const preCleaned = stripUnsafeStyleRules(trimmed)
  const sanitized = DOMPurify.sanitize(preCleaned, {
    USE_PROFILES: { html: true },
    FORCE_BODY: true,
    ADD_TAGS: ['style'],
    ADD_ATTR: [
      'target',
      'rel',
      'bgcolor',
      'align',
      'valign',
      'cellpadding',
      'cellspacing',
      'border',
      'width',
      'height',
      'style',
      'class',
      'id',
    ],
    FORBID_TAGS,
    FORBID_ATTR,
    ALLOW_DATA_ATTR: false,
  })

  const { background } = extractEmailBodyBackground({ html: trimmed })
  return { html: sanitized.trim(), ...(background ? { bodyBackground: background } : {}) }
}
