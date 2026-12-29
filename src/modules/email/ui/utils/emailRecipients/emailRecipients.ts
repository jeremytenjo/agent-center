import { z } from 'zod'
import type { EmailThreadSummary } from '../../../../../schemas/email.schema'

export type EmailRecipient = {
  email: string
  name: string
}

const EMAIL_PATTERN = /[^\s<>"',;]+@[^\s<>"',;]+\.[^\s<>"',;]+/

/** Splits an address header on commas that sit outside quotes and angle brackets. */
export function splitAddressList(props: { value: string }): { parts: string[] } {
  const parts: string[] = []
  let current = ''
  let quoted = false
  let angled = false
  for (const char of props.value) {
    if (char === '"') quoted = !quoted
    else if (char === '<' && !quoted) angled = true
    else if (char === '>' && !quoted) angled = false
    if ((char === ',' || char === ';') && !quoted && !angled) {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }
  parts.push(current)
  return { parts: parts.map((part) => part.trim()).filter(Boolean) }
}

/** Parses one address (`Name <a@b.c>`, `"Name" <a@b.c>` or `a@b.c`). */
export function parseAddress(props: { value: string }): {
  recipient: EmailRecipient | null
} {
  const value = props.value.trim()
  const match = value.match(EMAIL_PATTERN)
  if (!match) return { recipient: null }
  const email = match[0].toLowerCase()
  const angle = value.indexOf('<')
  const name =
    angle > 0
      ? value
          .slice(0, angle)
          .trim()
          .replace(/^["']|["']$/g, '')
          .trim()
      : ''
  return { recipient: { email, name: name && name.toLowerCase() !== email ? name : '' } }
}

/**
 * Collects the people in the given threads' From and To headers, without the
 * account's own addresses, most frequent first and then most recent.
 */
export function collectEmailRecipients(props: {
  threads: readonly EmailThreadSummary[]
  excludeEmails?: readonly string[]
}): { recipients: EmailRecipient[] } {
  const exclude = new Set((props.excludeEmails ?? []).map((item) => item.toLowerCase()))
  const seen = new Map<string, EmailRecipient & { count: number; latest: number }>()
  for (const thread of props.threads) {
    const time = Date.parse(thread.date)
    const latest = Number.isNaN(time) ? 0 : time
    for (const headerValue of [thread.from, thread.to]) {
      for (const part of splitAddressList({ value: headerValue }).parts) {
        const { recipient } = parseAddress({ value: part })
        if (!recipient || exclude.has(recipient.email)) continue
        const existing = seen.get(recipient.email)
        if (existing) {
          existing.count += 1
          existing.latest = Math.max(existing.latest, latest)
          if (!existing.name && recipient.name) existing.name = recipient.name
        } else {
          seen.set(recipient.email, { ...recipient, count: 1, latest })
        }
      }
    }
  }
  const recipients = [...seen.values()]
    .sort((a, b) => b.count - a.count || b.latest - a.latest)
    .map(({ email, name }) => ({ email, name }))
  return { recipients }
}

/** The address being typed: the text after the last comma or semicolon. */
export function currentRecipientToken(props: { value: string }): {
  token: string
  prefix: string
} {
  const index = Math.max(props.value.lastIndexOf(','), props.value.lastIndexOf(';'))
  return {
    token: props.value.slice(index + 1).trim(),
    prefix: index === -1 ? '' : props.value.slice(0, index + 1),
  }
}

/**
 * Suggests recipients whose address or name matches the token being typed,
 * skipping addresses already in the field. Matches at the start of the
 * address, the name or a word of the name come first, then the `searched`
 * contacts (already matched by Google, kept in its order), then other matches.
 */
export function suggestEmailRecipients(props: {
  value: string
  recipients: readonly EmailRecipient[]
  searched?: readonly EmailRecipient[]
  limit?: number
}): { suggestions: EmailRecipient[] } {
  const { token, prefix } = currentRecipientToken({ value: props.value })
  const query = token.toLowerCase()
  if (!query) return { suggestions: [] }
  const chosen = new Set(
    splitAddressList({ value: prefix })
      .parts.map((part) => parseAddress({ value: part }).recipient?.email)
      .filter((email): email is string => Boolean(email)),
  )
  const starts: EmailRecipient[] = []
  const contains: EmailRecipient[] = []
  for (const recipient of props.recipients) {
    if (chosen.has(recipient.email)) continue
    const name = recipient.name.toLowerCase()
    if (recipient.email === query) continue
    if (
      recipient.email.startsWith(query) ||
      name.startsWith(query) ||
      name.split(/\s+/).some((word) => word.startsWith(query))
    ) {
      starts.push(recipient)
    } else if (recipient.email.includes(query) || name.includes(query)) {
      contains.push(recipient)
    }
  }
  const searched = (props.searched ?? []).filter(
    (recipient) => !chosen.has(recipient.email) && recipient.email !== query,
  )
  const seen = new Set<string>()
  const suggestions = [...starts, ...searched, ...contains].filter((recipient) => {
    if (seen.has(recipient.email)) return false
    seen.add(recipient.email)
    return true
  })
  return { suggestions: suggestions.slice(0, props.limit ?? 8) }
}

/** Replaces the token being typed with the chosen address and a separator. */
export function applyEmailRecipient(props: { value: string; email: string }): {
  value: string
} {
  const { prefix } = currentRecipientToken({ value: props.value })
  const head = prefix ? `${prefix.trimEnd()} ` : ''
  return { value: `${head}${props.email}, ` }
}

/** Joins the field's addresses with `, `, dropping empty entries and trailing separators. */
export function normalizeRecipientList(props: { value: string }): { value: string } {
  return { value: splitAddressList({ value: props.value }).parts.join(', ') }
}

const mailboxSchema = z.email()

/** Validates a complete address list before it is submitted. */
export function recipientFieldError(props: { value: string; required?: boolean }): {
  error: string | null
} {
  const { parts } = splitAddressList({ value: props.value })
  if (!parts.length) {
    return {
      error: props.required || props.value.trim() ? 'Enter an email address.' : null,
    }
  }
  if (parts.join(', ').length > 500) return { error: 'Use 500 characters or fewer.' }
  const invalid = parts.find((part) => {
    const named = part.match(/^[^<>]+<([^<>]+)>$/)
    return !mailboxSchema.safeParse(named?.[1] ?? part).success
  })
  return { error: invalid ? 'Enter valid email addresses separated by commas.' : null }
}
