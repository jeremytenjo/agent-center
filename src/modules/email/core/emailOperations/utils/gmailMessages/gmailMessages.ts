import {
  type GmailPart,
  type GmailHeader,
  parseEmailPayload,
} from '../../../parseEmailPayload/parseEmailPayload'
import type { EmailStoredAccount } from '../../../../../personalConnections/core/gmailStore/gmailStore'
import type {
  EmailMessage,
  EmailThreadSummary,
} from '../../../../../../schemas/email.schema'
import { fetchGmailAttachment } from '../gmailCall/gmailCall'
import { decodeHtmlEntities } from '../../../decodeHtmlEntities/decodeHtmlEntities'

export type GmailApiMessage = {
  id: string
  threadId: string
  labelIds?: string[]
  snippet?: string
  internalDate?: string
  raw?: string
  payload?: GmailPart & { headers?: GmailHeader[] }
}

export type GmailApiThread = {
  id: string
  snippet?: string
  historyId?: string
  messages?: GmailApiMessage[]
}

const header = (headers: GmailHeader[] | undefined, name: string): string =>
  headers?.find((item) => item.name?.toLowerCase() === name.toLowerCase())?.value ?? ''

export async function toEmailMessage(props: {
  fullText?: boolean
  message: GmailApiMessage
  account?: EmailStoredAccount
}): Promise<{
  message: EmailMessage
}> {
  const raw = props.message
  const headers = raw.payload?.headers
  const account = props.account
  const extracted = await parseEmailPayload({
    payload: raw.payload,
    raw: raw.raw,
    fullText: props.fullText,
    ...(account && !props.fullText
      ? {
          fetchAttachment: async (attachmentId: string) =>
            (
              await fetchGmailAttachment({
                account,
                messageId: raw.id,
                attachmentId,
              })
            ).data,
        }
      : {}),
  })
  const cc = header(headers, 'Cc')
  const replyTo = header(headers, 'Reply-To')
  const messageIdHeader = header(headers, 'Message-ID')
  const references = header(headers, 'References')
  return {
    message: {
      id: raw.id,
      threadId: raw.threadId,
      from: header(headers, 'From'),
      to: header(headers, 'To'),
      ...(cc ? { cc } : {}),
      ...(replyTo ? { replyTo } : {}),
      subject: header(headers, 'Subject') || '(no subject)',
      date: header(headers, 'Date'),
      snippet: decodeHtmlEntities(raw.snippet ?? ''),
      body: extracted.body,
      ...(extracted.html ? { html: extracted.html } : {}),
      ...(messageIdHeader ? { messageIdHeader } : {}),
      ...(references ? { references } : {}),
      labelIds: raw.labelIds ?? [],
      attachments: extracted.attachments,
    },
  }
}

/** Splits an address header that may list several (`To: a, "B, C" <b@x>`). */
function splitAddresses(value: string): string[] {
  return value
    .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map((item) => item.trim())
    .filter(Boolean)
}

const addressKey = (value: string): string =>
  (/<([^>]+)>/.exec(value)?.[1] ?? value).trim().toLowerCase()

/**
 * Everyone in a thread except you, most recent first: the senders and
 * recipients of every message. You are the account's own address and whoever
 * sent the messages Gmail labels SENT.
 */
function threadParticipants(props: {
  messages: GmailApiMessage[]
  selfEmails: readonly string[]
}): string[] {
  const self = new Set(props.selfEmails.map((item) => item.toLowerCase()))
  for (const message of props.messages) {
    if (!message.labelIds?.includes('SENT')) continue
    const from = header(message.payload?.headers, 'From')
    if (from) self.add(addressKey(from))
  }
  const seen = new Map<string, string>()
  for (const message of [...props.messages].reverse()) {
    const headers = message.payload?.headers
    for (const name of ['From', 'To', 'Cc']) {
      for (const address of splitAddresses(header(headers, name))) {
        const key = addressKey(address)
        if (!key || self.has(key)) continue
        const known = seen.get(key)
        // Keep the form that carries a display name.
        if (known === undefined || (!known.includes('<') && address.includes('<'))) {
          seen.set(key, address)
        }
      }
    }
  }
  return [...seen.values()]
}

export function toThreadSummary(props: {
  thread: GmailApiThread
  selfEmails?: readonly string[]
}): {
  summary: EmailThreadSummary
  /**
   * Whether the thread belongs in the inbox: Gmail has it there, or you
   * started it and nobody answered yet. An archived conversation is out.
   */
  inInbox: boolean
} {
  const messages = props.thread.messages ?? []
  const latest = messages[messages.length - 1]
  const first = messages[0]
  const headers = latest?.payload?.headers ?? first?.payload?.headers
  const allLabels = new Set(messages.flatMap((item) => item.labelIds ?? []))
  const inInbox =
    allLabels.has('INBOX') ||
    (messages.length > 0 && messages.every((item) => item.labelIds?.includes('SENT')))
  return {
    inInbox,
    summary: {
      id: props.thread.id,
      subject:
        header(first?.payload?.headers, 'Subject') ||
        header(headers, 'Subject') ||
        '(no subject)',
      snippet: decodeHtmlEntities(latest?.snippet ?? props.thread.snippet ?? ''),
      from: header(latest?.payload?.headers, 'From') || header(headers, 'From'),
      participants: threadParticipants({ messages, selfEmails: props.selfEmails ?? [] }),
      to: header(latest?.payload?.headers, 'To') || header(headers, 'To'),
      date: header(latest?.payload?.headers, 'Date') || header(headers, 'Date'),
      messageCount: Math.max(messages.length, 1),
      unread: allLabels.has('UNREAD'),
      starred: allLabels.has('STARRED'),
      labelIds: [...allLabels],
    },
  }
}
