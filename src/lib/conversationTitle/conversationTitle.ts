const DEFAULT_MAX_LENGTH = 60

/**
 * The first line of a message makes a useful conversation title. Strip the
 * markdown that would read like noise, collapse whitespace, and cut on a word
 * boundary so the sidebar and header stay readable.
 */
export function deriveConversationTitle(props: {
  message: string
  attachments?: { name: string }[]
  maxLength?: number
}): string | undefined {
  const maxLength = props.maxLength ?? DEFAULT_MAX_LENGTH
  const line = props.message
    .split('\n')
    .map((candidate) => candidate.trim())
    .map((candidate) => candidate.replace(/^```[a-z]*$/i, '').trim())
    .map((candidate) => candidate.replace(/^(?:#{1,6}|[-*+>]|\d+[.)])\s+/, '').trim())
    .find((candidate) => candidate.length > 0)
  const source = line || props.attachments?.[0]?.name || ''
  const normalized = source.replace(/\s+/g, ' ').trim()
  if (!normalized) return undefined
  if (normalized.length <= maxLength) return normalized
  const cut = normalized.slice(0, maxLength)
  const boundary = cut.lastIndexOf(' ')
  return `${(boundary > 20 ? cut.slice(0, boundary) : cut).trimEnd()}…`
}
