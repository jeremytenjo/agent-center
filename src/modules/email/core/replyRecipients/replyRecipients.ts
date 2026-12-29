import type { EmailMessage, EmailReplyMode } from '../../../../schemas/email.schema'

export type ReplyRecipient = {
  raw: string
  email: string
  name: string
}

const EMAIL_ANGLE_REGEX = /<([^<>@\s]+@[^<>@\s]+)>/
const EMAIL_BARE_REGEX = /([^\s<>"',;]+@[^\s<>"',;]+\.[^\s<>"',;]+)/

function splitAddressHeader(props: { value?: string }): { parts: string[] } {
  const value = props.value ?? ''
  if (!value.trim()) return { parts: [] }
  const parts: string[] = []
  let current = ''
  let quoted = false
  let angled = false
  Array.from(value).forEach((char) => {
    if (char === '"') quoted = !quoted
    else if (char === '<' && !quoted) angled = true
    else if (char === '>' && !quoted) angled = false
    if ((char === ',' || char === ';') && !quoted && !angled) {
      parts.push(current)
      current = ''
      return
    }
    current += char
  })
  parts.push(current)
  return { parts: parts.map((part) => part.trim()).filter(Boolean) }
}

function parseReplyRecipient(props: { raw: string }): {
  recipient: ReplyRecipient | null
} {
  const trimmed = props.raw.trim()
  if (!trimmed) return { recipient: null }
  const angleMatch = trimmed.match(EMAIL_ANGLE_REGEX)
  const bareMatch = trimmed.match(EMAIL_BARE_REGEX)
  const email = (angleMatch?.[1] ?? bareMatch?.[1] ?? '').toLowerCase()
  if (!email) return { recipient: null }
  const angle = trimmed.indexOf('<')
  const rawName =
    angle > 0
      ? trimmed
          .slice(0, angle)
          .trim()
          .replace(/^["']|["']$/g, '')
          .trim()
      : ''
  const name = rawName && rawName.toLowerCase() !== email ? rawName : email
  return { recipient: { raw: trimmed, email, name } }
}

function parseAddressList(props: { value?: string }): { recipients: ReplyRecipient[] } {
  const recipients = splitAddressHeader({ value: props.value })
    .parts.map((part) => parseReplyRecipient({ raw: part }).recipient)
    .filter((item): item is ReplyRecipient => item !== null)
  return { recipients }
}

function replyAddresses(props: { message: EmailMessage }): {
  recipients: ReplyRecipient[]
} {
  const { recipients } = parseAddressList({ value: props.message.replyTo })
  return recipients.length
    ? { recipients }
    : parseAddressList({ value: props.message.from })
}

function collectSelfEmails(props: {
  messages: readonly EmailMessage[]
  accountEmail?: string
}): { selfEmails: Set<string> } {
  const selfEmails = new Set<string>()
  const normalizedAccount = props.accountEmail?.trim().toLowerCase()
  if (normalizedAccount) selfEmails.add(normalizedAccount)
  props.messages.forEach((message) => {
    if (!message.labelIds.includes('SENT')) return
    const sender = parseReplyRecipient({ raw: message.from }).recipient
    if (sender) selfEmails.add(sender.email)
  })
  return { selfEmails }
}

function collectKnownRecipients(props: {
  messages: readonly EmailMessage[]
  fallbackFrom?: string
  fallbackParticipants?: readonly string[]
}): { knownByEmail: Map<string, ReplyRecipient> } {
  const knownByEmail = new Map<string, ReplyRecipient>()
  const record = (recipient: ReplyRecipient): void => {
    const existing = knownByEmail.get(recipient.email)
    const hasDisplayName = recipient.name !== recipient.email
    const existingHasDisplayName = existing ? existing.name !== existing.email : false
    if (
      !existing ||
      (!existingHasDisplayName && hasDisplayName) ||
      (!existing.raw.includes('<') && recipient.raw.includes('<'))
    ) {
      knownByEmail.set(recipient.email, recipient)
    }
  }
  props.messages.forEach((message) => {
    ;[message.from, message.replyTo, message.to, message.cc].forEach((header) => {
      parseAddressList({ value: header }).recipients.forEach(record)
    })
  })
  if (props.fallbackFrom) {
    parseAddressList({ value: props.fallbackFrom }).recipients.forEach(record)
  }
  ;(props.fallbackParticipants ?? []).forEach((participant) => {
    parseAddressList({ value: participant }).recipients.forEach(record)
  })
  return { knownByEmail }
}

function dedupeRecipients(props: {
  list: readonly ReplyRecipient[]
  exclude: ReadonlySet<string>
  knownByEmail: ReadonlyMap<string, ReplyRecipient>
}): { recipients: ReplyRecipient[] } {
  const seen = new Set<string>(props.exclude)
  const recipients: ReplyRecipient[] = []
  props.list.forEach((item) => {
    if (seen.has(item.email)) return
    seen.add(item.email)
    recipients.push(props.knownByEmail.get(item.email) ?? item)
  })
  return { recipients }
}

function isOutgoing(props: { message: EmailMessage; selfEmails: ReadonlySet<string> }): {
  outgoing: boolean
} {
  const sender = parseReplyRecipient({ raw: props.message.from }).recipient
  if (sender && props.selfEmails.has(sender.email)) return { outgoing: true }
  return { outgoing: props.message.labelIds.includes('SENT') }
}

/**
 * Resolves `To` and `Cc` recipients for a thread reply in either `reply-all`
 * or `reply` mode, excluding the account's own addresses (with a note-to-self
 * fallback when no other participant exists).
 */
export function resolveReplyRecipients(props: {
  messages: readonly EmailMessage[]
  accountEmail?: string
  mode: EmailReplyMode
  fallbackFrom?: string
  fallbackParticipants?: readonly string[]
}): {
  to: ReplyRecipient[]
  cc: ReplyRecipient[]
  recipients: ReplyRecipient[]
  toHeader: string
  ccHeader: string
  recipientNames: string[]
} {
  const { selfEmails } = collectSelfEmails({
    messages: props.messages,
    accountEmail: props.accountEmail,
  })
  const { knownByEmail } = collectKnownRecipients({
    messages: props.messages,
    fallbackFrom: props.fallbackFrom,
    fallbackParticipants: props.fallbackParticipants,
  })

  let to: ReplyRecipient[] = []
  let cc: ReplyRecipient[] = []

  if (props.messages.length === 0) {
    const fromList = parseAddressList({ value: props.fallbackFrom }).recipients
    const participantList = (props.fallbackParticipants ?? []).flatMap(
      (item) => parseAddressList({ value: item }).recipients,
    )
    const primary = dedupeRecipients({
      list: fromList,
      exclude: selfEmails,
      knownByEmail,
    }).recipients
    const others = dedupeRecipients({
      list: participantList,
      exclude: selfEmails,
      knownByEmail,
    }).recipients
    to = primary.length > 0 ? primary : others.slice(0, 1)
    if (props.mode === 'reply-all') {
      const toEmails = new Set([...selfEmails, ...to.map((item) => item.email)])
      cc = dedupeRecipients({
        list: others,
        exclude: toEmails,
        knownByEmail,
      }).recipients
    }
    if (to.length === 0 && fromList[0]) {
      to = [knownByEmail.get(fromList[0].email) ?? fromList[0]]
    }
  } else {
    const latest = props.messages[props.messages.length - 1]!
    const latestIncoming = [...props.messages]
      .reverse()
      .find((message) => !isOutgoing({ message, selfEmails }).outgoing)
    const latestIsOutgoing = isOutgoing({ message: latest, selfEmails }).outgoing

    if (!latestIsOutgoing) {
      to = dedupeRecipients({
        list: replyAddresses({ message: latest }).recipients,
        exclude: selfEmails,
        knownByEmail,
      }).recipients
      if (props.mode === 'reply-all') {
        const excludeCc = new Set([...selfEmails, ...to.map((item) => item.email)])
        cc = dedupeRecipients({
          list: [
            ...parseAddressList({ value: latest.to }).recipients,
            ...parseAddressList({ value: latest.cc }).recipients,
          ],
          exclude: excludeCc,
          knownByEmail,
        }).recipients
      }
    } else {
      const latestTo = dedupeRecipients({
        list: parseAddressList({ value: latest.to }).recipients,
        exclude: selfEmails,
        knownByEmail,
      }).recipients
      if (props.mode === 'reply-all') {
        to =
          latestTo.length > 0
            ? latestTo
            : latestIncoming
              ? dedupeRecipients({
                  list: replyAddresses({ message: latestIncoming }).recipients,
                  exclude: selfEmails,
                  knownByEmail,
                }).recipients
              : []
        const excludeCc = new Set([...selfEmails, ...to.map((item) => item.email)])
        cc = dedupeRecipients({
          list: parseAddressList({ value: latest.cc }).recipients,
          exclude: excludeCc,
          knownByEmail,
        }).recipients
      } else {
        const incomingTo = latestIncoming
          ? dedupeRecipients({
              list: replyAddresses({ message: latestIncoming }).recipients,
              exclude: selfEmails,
              knownByEmail,
            }).recipients
          : []
        to = incomingTo.length > 0 ? incomingTo : latestTo.slice(0, 1)
      }
    }

    if (to.length === 0) {
      const selfFallback =
        parseAddressList({ value: latest.from }).recipients[0] ??
        parseAddressList({ value: latest.to }).recipients[0]
      if (selfFallback) {
        to = [knownByEmail.get(selfFallback.email) ?? selfFallback]
      }
    }
  }

  const recipients = [...to, ...cc]
  return {
    to,
    cc,
    recipients,
    toHeader: to.map((item) => item.raw).join(', '),
    ccHeader: cc.map((item) => item.raw).join(', '),
    recipientNames: recipients.map((item) => item.name),
  }
}
