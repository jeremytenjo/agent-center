import type { EmailStoredAccount } from '../../../../personalConnections/core/gmailStore/gmailStore'
import { uploadGmailMime } from '../../uploadGmailMime/uploadGmailMime'
import { gmailCall } from '../utils/gmailCall/gmailCall'
import type {
  EmailOutgoingAttachment,
  EmailReplyTarget,
} from '../../../../../schemas/email.schema'
import { findEmailAccount } from '../../emailAccounts/emailAccounts'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../core/errors/AgentCenterError'
import { buildRawEmail } from '../../buildRawEmail/buildRawEmail'
import { resolveReplyRecipients } from '../../replyRecipients/replyRecipients'
import { getEmailThread } from '../emailOperations'

async function sendMimeViaGmail(props: {
  account: EmailStoredAccount
  raw: string
  mime: string
  threadId?: string
  hasAttachments: boolean
}): Promise<{ id?: string }> {
  if (props.account.mode === 'oauth' && props.hasAttachments)
    return uploadGmailMime({
      account: props.account,
      mime: props.mime,
      ...(props.threadId ? { threadId: props.threadId } : {}),
    })
  const payload = props.threadId
    ? { raw: props.raw, threadId: props.threadId }
    : { raw: props.raw }
  return gmailCall<{ id?: string }>({
    account: props.account,
    oauth: { method: 'POST', path: '/messages/send', body: payload },
    gws: [
      'gmail',
      'users',
      'messages',
      'send',
      '--params',
      JSON.stringify({ userId: 'me' }),
      '--json',
      JSON.stringify(payload),
    ],
  })
}

/** Replies to an existing email thread, preserving threading headers. Defaults to Reply all. */
export async function replyEmailThread(props: {
  root: string
  accountId: string
  threadId: string
  body: string
  to?: string
  cc?: string
  replyAll?: boolean
  reviewedTarget?: EmailReplyTarget
  subject?: string
  attachments?: EmailOutgoingAttachment[]
}): Promise<{ sent: true; id?: string }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const { messages } = await getEmailThread({
    root: props.root,
    accountId: props.accountId,
    threadId: props.threadId,
  })
  const latest = messages[messages.length - 1]
  const resolved = resolveReplyRecipients({
    messages,
    ...(account.email ? { accountEmail: account.email } : {}),
    mode: props.replyAll === false ? 'reply' : 'reply-all',
  })
  const explicitTo = props.to?.trim()
  const to = explicitTo || resolved.toHeader
  const cc = explicitTo ? props.cc?.trim() || '' : props.cc?.trim() || resolved.ccHeader
  const target = props.reviewedTarget
  if (
    target &&
    (latest?.id !== target.messageId || to !== target.to || cc !== target.cc)
  ) {
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message:
        'The reply target changed. Review the latest message and recipients before sending.',
    })
  }
  if (!to)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Choose a recipient to reply to.',
    })
  const baseSubject = props.subject?.trim() || latest?.subject || '(no subject)'
  const subject = /^re:/i.test(baseSubject) ? baseSubject : `Re: ${baseSubject}`
  const references = [latest?.references, latest?.messageIdHeader]
    .filter(Boolean)
    .join(' ')
  const { raw, mime } = buildRawEmail({
    to,
    ...(cc ? { cc } : {}),
    subject,
    body: props.body,
    ...(latest?.messageIdHeader ? { inReplyTo: latest.messageIdHeader } : {}),
    ...(references ? { references } : {}),
    ...(props.attachments?.length ? { attachments: props.attachments } : {}),
  })
  const result = await sendMimeViaGmail({
    account,
    raw,
    mime,
    threadId: props.threadId,
    hasAttachments: Boolean(props.attachments?.length),
  })
  return { sent: true, ...(result.id ? { id: result.id } : {}) }
}

/** Sends a new email message. */
export async function sendEmailMessage(props: {
  root: string
  accountId: string
  to: string
  cc?: string
  bcc?: string
  subject: string
  body: string
  attachments?: EmailOutgoingAttachment[]
}): Promise<{ sent: true; id?: string }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const { raw, mime } = buildRawEmail({
    to: props.to,
    ...(props.cc ? { cc: props.cc } : {}),
    ...(props.bcc ? { bcc: props.bcc } : {}),
    subject: props.subject,
    body: props.body,
    ...(props.attachments?.length ? { attachments: props.attachments } : {}),
  })
  const result = await sendMimeViaGmail({
    account,
    raw,
    mime,
    hasAttachments: Boolean(props.attachments?.length),
  })
  return { sent: true, ...(result.id ? { id: result.id } : {}) }
}
