import {
  isNeutralBackground,
  isNeutralTextColor,
} from '../neutralEmailColors/neutralEmailColors'

// Layout markup that only reads right on the light canvas it was designed for.
const LAYOUT_PATTERN = /<(table|style|img)\b/i
// Explicit colors count too: an email that paints its own colored text or
// backgrounds would be unreadable on the dark transparent surface. Default
// ink (black, dark gray) and default page backgrounds (none, white) do not:
// dark mode replaces them.
const TEXT_COLOR_PATTERN = /(?:^|[\s;"'{])color\s*:\s*([^;"'}]+)/gi
const FONT_COLOR_PATTERN = /<font\b[^>]*\bcolor\s*=\s*["']?([^"'\s>]+)/gi
const BACKGROUND_PATTERN = /background(?:-color)?\s*:\s*([^;"'}]+)/gi
const BGCOLOR_PATTERN = /\bbgcolor\s*=\s*["']?([^"'\s>]+)/gi

function matchedValues(html: string, pattern: RegExp): string[] {
  return [...html.matchAll(pattern)].map((match) => match[1] ?? '')
}

const EMAIL_CSP =
  "default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'; font-src https: data:;"

/**
 * Detects whether an email HTML payload uses rich layout/branding markup
 * (tables, images, colored text or backgrounds) that should render on a light canvas.
 * Default black or gray text and white or transparent backgrounds stay plain.
 */
export function isRichEmailHtml(props: { html: string }): { rich: boolean } {
  const html = props.html
  if (LAYOUT_PATTERN.test(html)) return { rich: true }
  const textColors = [
    ...matchedValues(html, TEXT_COLOR_PATTERN),
    ...matchedValues(html, FONT_COLOR_PATTERN),
  ]
  const backgrounds = [
    ...matchedValues(html, BACKGROUND_PATTERN),
    ...matchedValues(html, BGCOLOR_PATTERN),
  ]
  const rich =
    textColors.some((value) => !isNeutralTextColor({ value }).neutral) ||
    backgrounds.some((value) => !isNeutralBackground({ value }).neutral)
  return { rich }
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
    // Plain mail keeps only default ink and page colors (see isRichEmailHtml);
    // replace them so the text follows the app's theme.
    ...(props.rich
      ? []
      : [
          'body *:not(a) { color: inherit !important; background-color: transparent !important; }',
          'font[color] { color: inherit !important; }',
          `a { color: ${linkColor} !important; }`,
        ]),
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
