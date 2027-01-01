import {
  emailSubmissionSchema,
  emailAgentSearchResultSchema,
  type EmailAgentSearchResult,
  type EmailAccount,
  type EmailCliKind,
  type EmailFolder,
  type EmailMessage,
  type EmailOutgoingAttachment,
  type EmailReplyTarget,
  type EmailThreadSummary,
} from '../../../../../schemas/email.schema'
import { apiDelete, apiPost, apiUrl } from '../../../../../utils/api/api/api'

export type DetectedEmailCli = {
  cli: EmailCliKind
  label: string
  binaryPath?: string
  note: string
}

export type EmailAccountsResponse = {
  accounts: EmailAccount[]
  detectedClis: DetectedEmailCli[]
}

export type EmailThreadsResponse = {
  threads: EmailThreadSummary[]
  nextPageToken?: string
}

export type EmailThreadResponse = {
  messages: EmailMessage[]
}

export const EMAIL_EVENTS = { types: ['email-changed'] }

export function emailContactsPath(props: { accountId: string; query: string }): string {
  const params = new URLSearchParams({ accountId: props.accountId, q: props.query })
  return `/api/email/contacts?${params}`
}

export function emailContactPhotosPath(props: { accountId: string }): string {
  const params = new URLSearchParams({ accountId: props.accountId })
  return `/api/email/contact-photos?${params}`
}

export function emailContactPhotoPath(props: {
  accountId: string
  email: string
}): string {
  const params = new URLSearchParams({
    accountId: props.accountId,
    email: props.email.trim().toLowerCase(),
  })
  return `/api/email/contact-photo?${params}`
}

export function emailThreadsPath(props: {
  accountId: string
  folder: EmailFolder
  query?: string
  pageToken?: string
  maxResults?: number
}): string {
  const params = new URLSearchParams({
    accountId: props.accountId,
    folder: props.folder,
    ...(props.query?.trim() ? { q: props.query.trim() } : {}),
    ...(props.pageToken ? { pageToken: props.pageToken } : {}),
    ...(props.maxResults ? { maxResults: String(props.maxResults) } : {}),
  })
  return `/api/email/threads?${params}`
}

/** Asks the email agent to find threads in one account from a natural-language request. */
export async function searchEmailWithAgent(props: {
  accountId: string
  request: string
}): Promise<EmailAgentSearchResult> {
  return apiPost({
    path: '/api/email/agent-search',
    body: { accountId: props.accountId, request: props.request },
    schema: emailAgentSearchResultSchema,
  })
}

export function emailThreadPath(props: { accountId: string; threadId: string }): string {
  const params = new URLSearchParams({ accountId: props.accountId })
  return `/api/email/threads/${encodeURIComponent(props.threadId)}?${params}`
}

/** An attachment's size for display, for example `40 KB`. */
export function formatAttachmentSize(props: { bytes: number }): { label: string } {
  const { bytes } = props
  return {
    label:
      bytes >= 1024 * 1024
        ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
        : bytes >= 1024
          ? `${Math.round(bytes / 1024)} KB`
          : `${bytes} B`,
  }
}

/**
 * Downloads one attachment as a `File` typed from the thread's metadata. The
 * server always answers with opaque bytes, so previews render from a Blob.
 */
export async function loadEmailAttachment(props: {
  accountId: string
  threadId: string
  messageId: string
  index: number
  filename: string
  mimeType: string
  signal?: AbortSignal
}): Promise<{ file: File }> {
  const params = new URLSearchParams({ accountId: props.accountId })
  const response = await fetch(
    apiUrl(
      `/api/email/threads/${encodeURIComponent(props.threadId)}/messages/${encodeURIComponent(props.messageId)}/attachments/${props.index}?${params}`,
    ),
    props.signal ? { signal: props.signal } : {},
  )
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    let message = `Could not load ${props.filename}.`
    try {
      message =
        (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? message
    } catch {
      // Keep the generic message.
    }
    throw new Error(message)
  }
  const blob = await response.blob()
  return { file: new File([blob], props.filename, { type: props.mimeType }) }
}

export async function connectEmailCli(props: {
  cli: EmailCliKind
  account?: string
  label?: string
}): Promise<{ account: EmailAccount }> {
  return apiPost<{ account: EmailAccount }>({
    path: '/api/email/accounts',
    body: {
      cli: props.cli,
      ...(props.account?.trim() ? { account: props.account.trim() } : {}),
      ...(props.label?.trim() ? { label: props.label.trim() } : {}),
    },
  })
}

export async function disconnectEmail(props: { id: string }): Promise<void> {
  await apiDelete({
    path: `/api/email/accounts/${encodeURIComponent(props.id)}`,
    body: {},
  })
}

export async function archiveThread(props: {
  accountId: string
  threadId: string
}): Promise<void> {
  await apiPost({
    path: `/api/email/threads/${encodeURIComponent(props.threadId)}/archive`,
    body: { accountId: props.accountId },
  })
}

export async function unarchiveThread(props: {
  accountId: string
  threadId: string
}): Promise<void> {
  await apiPost({
    path: `/api/email/threads/${encodeURIComponent(props.threadId)}/unarchive`,
    body: { accountId: props.accountId },
  })
}

export async function trashThread(props: {
  accountId: string
  threadId: string
}): Promise<void> {
  await apiPost({
    path: `/api/email/threads/${encodeURIComponent(props.threadId)}/trash`,
    body: { accountId: props.accountId },
  })
}

export async function untrashThread(props: {
  accountId: string
  threadId: string
}): Promise<void> {
  await apiPost({
    path: `/api/email/threads/${encodeURIComponent(props.threadId)}/untrash`,
    body: { accountId: props.accountId },
  })
}

/** Starts, or reopens, the agent conversation dedicated to one email thread. */
export async function openThreadConversation(props: {
  accountId: string
  threadId: string
  subject?: string
}): Promise<{ conversationId: string }> {
  const { conversation } = await apiPost<{ conversation: { id: string } }>({
    path: `/api/email/threads/${encodeURIComponent(props.threadId)}/conversation`,
    body: {
      accountId: props.accountId,
      ...(props.subject ? { subject: props.subject } : {}),
    },
  })
  return { conversationId: conversation.id }
}

export async function modifyThreadLabels(props: {
  accountId: string
  threadId: string
  unread?: boolean
  starred?: boolean
}): Promise<void> {
  await apiPost({
    path: `/api/email/threads/${encodeURIComponent(props.threadId)}/labels`,
    body: {
      accountId: props.accountId,
      ...(props.unread !== undefined ? { unread: props.unread } : {}),
      ...(props.starred !== undefined ? { starred: props.starred } : {}),
    },
  })
}

export const OUTBOX_CHANGED = 'email-outbox-changed'
async function submit(props: { path: string; body: unknown }) {
  const result = await apiPost({ ...props, schema: emailSubmissionSchema })
  window.dispatchEvent(new CustomEvent(OUTBOX_CHANGED, { detail: result }))
}

export async function replyToThread(props: {
  accountId: string
  threadId: string
  body: string
  to?: string
  cc?: string
  replyAll?: boolean
  reviewedTarget?: EmailReplyTarget
  subject?: string
  attachments?: EmailOutgoingAttachment[]
}): Promise<void> {
  await submit({
    path: `/api/email/threads/${encodeURIComponent(props.threadId)}/reply`,
    body: {
      accountId: props.accountId,
      body: props.body,
      ...(props.to ? { to: props.to } : {}),
      ...(props.cc ? { cc: props.cc } : {}),
      ...(props.replyAll !== undefined ? { replyAll: props.replyAll } : {}),
      ...(props.reviewedTarget ? { reviewedTarget: props.reviewedTarget } : {}),
      ...(props.subject ? { subject: props.subject } : {}),
      ...(props.attachments?.length ? { attachments: props.attachments } : {}),
    },
  })
}

export async function sendEmail(props: {
  accountId: string
  to: string
  cc?: string
  bcc?: string
  subject: string
  body: string
  attachments?: EmailOutgoingAttachment[]
}): Promise<void> {
  await submit({
    path: '/api/email/send',
    body: {
      accountId: props.accountId,
      to: props.to,
      ...(props.cc ? { cc: props.cc } : {}),
      ...(props.bcc ? { bcc: props.bcc } : {}),
      subject: props.subject,
      body: props.body,
      ...(props.attachments?.length ? { attachments: props.attachments } : {}),
    },
  })
}

/** Extracts a readable display name from a raw RFC 2822 From header. */
export function formatSenderName(props: { from: string }): { name: string } {
  const trimmed = props.from.trim()
  if (!trimmed) return { name: 'Unknown' }
  const angle = trimmed.indexOf('<')
  if (angle > 0) {
    const label = trimmed
      .slice(0, angle)
      .trim()
      .replace(/^["']|["']$/g, '')
    if (label) return { name: label }
  }
  return { name: trimmed.replace(/^<|>$/g, '') }
}

/**
 * A thread row's title: the names of everyone in it except you. A thread
 * with no one else (a note to yourself) is titled by its latest sender.
 */
export function formatThreadTitle(props: {
  participants?: readonly string[]
  from: string
}): { title: string } {
  const names = (props.participants ?? []).map(
    (participant) => formatSenderName({ from: participant }).name,
  )
  if (names.length === 0) return { title: formatSenderName({ from: props.from }).name }
  return { title: names.join(', ') }
}

/** Formats an email Date header cleanly (time if today, short date otherwise). */
export function formatEmailDate(props: { date: string }): { label: string } {
  if (!props.date) return { label: '' }
  const parsed = new Date(props.date)
  if (Number.isNaN(parsed.getTime())) return { label: props.date.slice(0, 16) }
  const now = new Date()
  const sameDay =
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getDate() === now.getDate()
  if (sameDay) {
    return {
      label: parsed.toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      }),
    }
  }
  const sameYear = parsed.getFullYear() === now.getFullYear()
  return {
    label: parsed.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      ...(sameYear ? {} : { year: 'numeric' }),
    }),
  }
}
