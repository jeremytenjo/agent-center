import type { EmailMessage } from '../../../../../schemas/email.schema'

const EMAIL_ANGLE_REGEX = /<([^<>@\s]+@[^<>@\s]+)>/
const EMAIL_BARE_REGEX = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/
const QUOTE_HEADER_REGEX = /^On .+wrote:\s*$/i
const ORIGINAL_MESSAGE_REGEX = /^-{2,}\s*(Original Message|Forwarded message)\s*-{2,}$/i

/** Extracts the lowercase email address from an RFC 2822 address header. */
export function extractEmailAddress(props: { raw: string }): { email: string } {
  const trimmed = props.raw.trim()
  if (!trimmed) return { email: '' }
  const angleMatch = trimmed.match(EMAIL_ANGLE_REGEX)
  if (angleMatch?.[1]) return { email: angleMatch[1].toLowerCase() }
  const bareMatch = trimmed.match(EMAIL_BARE_REGEX)
  if (bareMatch?.[1]) return { email: bareMatch[1].toLowerCase() }
  return { email: '' }
}

/** Determines whether an email message was sent by the active account. */
export function isOutgoingMessage(props: {
  message: EmailMessage
  accountEmail?: string
}): { outgoing: boolean } {
  const fromEmail = extractEmailAddress({ raw: props.message.from }).email
  const account = props.accountEmail?.trim().toLowerCase() ?? ''
  if (account && fromEmail) {
    return { outgoing: fromEmail === account }
  }
  return { outgoing: props.message.labelIds.includes('SENT') }
}

/** Computes 1-2 uppercase initials for a sender's display name. */
export function getSenderInitials(props: { name: string }): { initials: string } {
  let cleaned = props.name
    .replace(/<[^>]*>/g, '')
    .replace(/\([^)]*\)?|\[[^\]]*\]?/g, ' ')
    .replace(/["']/g, '')
    .trim()
  // "Squires, Levi" is a last-name-first display name: read it as Levi Squires.
  const lastFirst = /^([^,]+),\s*([^,]+)$/.exec(cleaned)
  if (lastFirst) cleaned = `${lastFirst[2]} ${lastFirst[1]}`
  const parts = cleaned.split(/[\s._,-]+/).filter((part) => /^[\p{L}\p{N}]/u.test(part))
  if (parts.length === 0) return { initials: '?' }
  if (parts.length >= 2) {
    const first = parts[0]?.charAt(0) ?? ''
    const last = parts[parts.length - 1]?.charAt(0) ?? ''
    return { initials: `${first}${last}`.toUpperCase() }
  }
  return { initials: parts[0]!.slice(0, 2).toUpperCase() }
}

/**
 * Separates the main message body from trailing quoted email replies so
 * conversations read cleanly like text messages while preserving full history.
 */
export function splitQuotedBody(props: { body: string }): {
  mainText: string
  quotedText: string
} {
  const normalized = props.body.replace(/\r\n/g, '\n').trim()
  if (!normalized) return { mainText: '', quotedText: '' }

  const lines = normalized.split('\n')
  const splitIndex = lines.findIndex((line, index) => {
    const trimmed = line.trim()
    if (ORIGINAL_MESSAGE_REGEX.test(trimmed)) return true
    if (QUOTE_HEADER_REGEX.test(trimmed)) {
      const rest = lines.slice(index + 1)
      return rest.some((nextLine) => nextLine.trim().startsWith('>'))
    }
    return false
  })

  if (splitIndex > 0) {
    const mainText = lines.slice(0, splitIndex).join('\n').trim()
    const quotedText = lines.slice(splitIndex).join('\n').trim()
    if (mainText) return { mainText, quotedText }
  }

  // Also collapse a trailing block of '>' quoted lines if preceded by non-quoted text.
  const reversedIndex = [...lines].reverse().findIndex((line) => {
    const trimmed = line.trim()
    return trimmed.length > 0 && !trimmed.startsWith('>')
  })

  if (reversedIndex > 0) {
    const firstQuoteIndex = lines.length - reversedIndex
    const trailingLines = lines.slice(firstQuoteIndex)
    const hasQuotedLine = trailingLines.some((line) => line.trim().startsWith('>'))
    if (hasQuotedLine) {
      const mainText = lines.slice(0, firstQuoteIndex).join('\n').trim()
      const quotedText = trailingLines.join('\n').trim()
      if (mainText) return { mainText, quotedText }
    }
  }

  return { mainText: normalized, quotedText: '' }
}

/** Formats a centered chat time divider (e.g. "Today, 2:30 PM" or "Dec 17, 11:00 AM"). */
export function formatMessageTimestamp(props: { date: string }): { label: string } {
  if (!props.date) return { label: '' }
  const parsed = new Date(props.date)
  if (Number.isNaN(parsed.getTime())) return { label: props.date.slice(0, 16) }

  const now = new Date()
  const time = parsed.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })

  const sameDay =
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getDate() === now.getDate()
  if (sameDay) return { label: `Today ${time}` }

  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const isYesterday =
    parsed.getFullYear() === yesterday.getFullYear() &&
    parsed.getMonth() === yesterday.getMonth() &&
    parsed.getDate() === yesterday.getDate()
  if (isYesterday) return { label: `Yesterday ${time}` }

  const sameYear = parsed.getFullYear() === now.getFullYear()
  const datePart = parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
  return { label: `${datePart}, ${time}` }
}

const TIME_DIVIDER_GAP_MS = 60 * 60 * 1000

/** Returns true when a time divider should appear before a message bubble. */
export function shouldShowTimeDivider(props: {
  previousDate?: string
  currentDate: string
}): { show: boolean } {
  if (!props.previousDate) return { show: true }
  const prev = new Date(props.previousDate).getTime()
  const curr = new Date(props.currentDate).getTime()
  if (Number.isNaN(prev) || Number.isNaN(curr)) return { show: false }
  return { show: Math.abs(curr - prev) >= TIME_DIVIDER_GAP_MS }
}
