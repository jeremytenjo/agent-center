import { readChatView, setChatView } from '../../../../utils/host/useChatView/useChatView'

export type ChatFileLink = {
  /** Path relative to the workspace root the file tabs read from. */
  path: string
  line?: number
  column?: number
}

// A path segment never holds whitespace, quotes, angle brackets or backticks,
// so placeholders such as `<userData>/host` and shell commands stay plain text.
const SEGMENT = /^[^\s'"`<>|*?]+$/
// A decoded URL may hold spaces; it was one token in the text.
const URL_SEGMENT = /^[^\n'"`<>|*?]+$/
const LOCATION = /(?::(\d+)(?::(\d+))?|#L(\d+)(?:C(\d+))?(?:-L?\d+)?)$/

/**
 * Reads a local file reference from chat text (inline code or a link target):
 * an absolute path, a `file://` URL, or a relative path with a folder and a
 * file extension, with an optional `:line[:column]` or `#L<line>` suffix.
 * Absolute paths only resolve inside `root`, the active workspace, because
 * the file tabs never read outside the project. Returns null for anything
 * else, including web URLs, bare file names and paths without an extension.
 */
export function chatFileLink(props: {
  value: string
  root?: string
  roots?: string[]
  markdownLink?: boolean
}): ChatFileLink | null {
  let value = props.value.trim()
  if (!value) return null
  const fromUrl = /^file:\/\//i.test(value)
  if (fromUrl) value = value.slice('file://'.length)
  else if (/^[a-z][a-z0-9+.-]*:/i.test(value)) return null
  const encoded = fromUrl || props.markdownLink
  if (encoded) {
    try {
      value = decodeURIComponent(value)
    } catch {
      return null
    }
  }
  const location = value.match(LOCATION)
  if (location) value = value.slice(0, location.index)
  if (!(encoded ? URL_SEGMENT : SEGMENT).test(value) || !value.includes('/')) return null
  const name = value.split('/').pop() ?? ''
  if (!/\.[A-Za-z0-9]{1,10}$/.test(name)) return null
  let path = value.replace(/^\.\//, '')
  if (path.startsWith('/')) {
    const candidates = [...(props.roots ?? []), ...(props.root ? [props.root] : [])]
      .map((candidate) => candidate.replace(/\/+$/, ''))
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)
    const matchedRoot = candidates.find((candidate) => path.startsWith(`${candidate}/`))
    if (!matchedRoot) return null
    path = path.slice(matchedRoot.length + 1)
  } else if (path.startsWith('~')) return null
  if (
    !path ||
    path.split('/').some((part) => part === '..' || part === '' || part === '.git')
  )
    return null
  const line = location ? Number(location[1] ?? location[3]) : undefined
  const column = location ? Number(location[2] ?? location[4]) : undefined
  return {
    path,
    ...(line ? { line } : {}),
    ...(column ? { column } : {}),
  }
}

/**
 * Preserves `file://` URLs through `react-markdown`'s URL sanitizer (whose
 * `defaultUrlTransform` strips `file://` to `""`) so the link renderer can
 * resolve project file references and open them in the workspace Browser panel.
 */
export function chatMarkdownUrlTransform(props: {
  url: string
  fallback: (url: string) => string
}): { url: string } {
  const trimmed = props.url.trim()
  if (/^file:\/\//i.test(trimmed)) return { url: trimmed }
  return { url: props.fallback(props.url) }
}

/** Opens a file reference as a tab in the workspace Browser panel. */
export function openChatFileLink(props: { link: ChatFileLink }): void {
  // Chat View hides the workspace, so the file tab would never show.
  if (readChatView()) setChatView(false)
  window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: 'main' }))
  window.dispatchEvent(new CustomEvent('workspace-open-file', { detail: props.link }))
}
