// Explicit text colors count too: an email that paints its own (usually black)
// text would be unreadable on the dark transparent surface.
const RICH_HTML_PATTERN =
  /<(table|style|img)\b|bgcolor\s*=|background(?:-color)?\s*:|(?:^|[\s;"'{])color\s*:|<font\b[^>]*\bcolor\s*=/i

const EMAIL_CSP =
  "default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'; font-src https: data:;"

/**
 * Detects whether an email HTML payload uses rich layout/branding markup
 * (tables, images, explicit backgrounds or text colors) that should render on a light canvas.
 */
export function isRichEmailHtml(props: { html: string }): { rich: boolean } {
  return { rich: RICH_HTML_PATTERN.test(props.html) }
}

/**
 * Wraps sanitized email HTML in a self-contained HTML5 document with a strict
 * Content-Security-Policy and responsive base styles for a sandboxed iframe.
 */
export function buildEmailSrcDoc(props: {
  sanitizedHtml: string
  rich: boolean
  textColor?: string
  linkColor?: string
  /** The email's own `<body>` background, already validated as a plain color. */
  background?: string
}): { srcDoc: string } {
  const bodyBackground = props.rich ? (props.background ?? '#ffffff') : 'transparent'
  const bodyColor = props.rich ? '#18181b' : props.textColor || 'inherit'
  const linkColor = props.rich ? '#2563eb' : props.linkColor || 'currentColor'
  const padding = props.rich ? '14px' : '0'
  const colorScheme = props.rich ? 'light' : 'light dark'

  const srcDoc = [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    `<meta http-equiv="Content-Security-Policy" content="${EMAIL_CSP}" />`,
    '<base target="_blank" />',
    '<style>',
    `:root { color-scheme: ${colorScheme}; }`,
    '*, *::before, *::after { box-sizing: border-box; }',
    `html, body { margin: 0; padding: 0; background: ${bodyBackground}; color: ${bodyColor}; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Helvetica, Arial, sans-serif; font-size: 14px; line-height: 1.55; -webkit-text-size-adjust: 100%; overflow-x: auto; overflow-y: hidden; overflow-wrap: anywhere; word-break: break-word; }`,
    `body { padding: ${padding}; }`,
    // The iframe is sized to the content, so the document must never stretch to
    // the viewport; these beat an email's own `html, body { height: 100% }`.
    ':root, html > body { height: auto !important; min-height: 0 !important; }',
    'img { max-width: 100% !important; height: auto !important; }',
    'table { max-width: 100%; }',
    'pre, code { max-width: 100%; overflow-x: auto; }',
    `a { color: ${linkColor}; text-decoration: underline; text-underline-offset: 2px; }`,
    'blockquote { margin: 8px 0; padding-left: 12px; border-left: 2px solid rgba(127, 127, 127, 0.35); opacity: 0.85; }',
    'p:first-child { margin-top: 0; }',
    'p:last-child { margin-bottom: 0; }',
    '</style>',
    '</head>',
    '<body>',
    props.sanitizedHtml,
    '</body>',
    '</html>',
  ].join('\n')

  return { srcDoc }
}
