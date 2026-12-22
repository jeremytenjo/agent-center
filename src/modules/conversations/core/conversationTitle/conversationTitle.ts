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

/** The most words a generated title keeps. */
const MAX_GENERATED_WORDS = 6

/** Asks a model for a short name that says what the first message wants. */
export function conversationTitlePrompt(props: {
  message: string
  attachments?: { name: string }[]
}): string {
  const attachments = props.attachments?.length
    ? `\nAttached files: ${props.attachments.map((file) => file.name).join(', ')}`
    : ''
  return [
    'Name this conversation from the user’s first message.',
    'Reply with only the name: 2 to 5 words, sentence case, saying what the user wants done.',
    'Summarize the request instead of copying its opening words. No quotes, no trailing punctuation, no explanation.',
    '',
    '<message>',
    props.message.slice(0, 4000),
    '</message>',
    attachments,
  ].join('\n')
}

/**
 * The first line of a model's reply, without quotes, labels, markdown or
 * trailing punctuation, kept to a few words. Undefined when nothing usable is left.
 */
export function cleanGeneratedTitle(props: { text: string }): string | undefined {
  const line =
    props.text
      .split('\n')
      .map((candidate) => candidate.trim())
      .find((candidate) => candidate.length > 0 && !candidate.startsWith('```')) ?? ''
  const cleaned = line
    .replace(/^(?:title|name|conversation(?: name| title)?)\s*:\s*/i, '')
    .replace(/^[#*_>\-\s]+|[*_\s]+$/g, '')
    .replace(/^["'`“‘]+|["'`”’]+$/g, '')
    .replace(/[.!?:;,]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return undefined
  const words = cleaned.split(' ')
  const short = words.slice(0, MAX_GENERATED_WORDS).join(' ')
  return short.charAt(0).toUpperCase() + short.slice(1)
}
