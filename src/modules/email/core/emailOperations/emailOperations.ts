import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import type { EmailMessage } from '../../../../schemas/email.schema'
import { type EmailStoredAccount } from '../../../personalConnections/core/gmailStore/gmailStore'

import { findEmailAccount } from '../emailAccounts/emailAccounts'
import { findEmailAttachment } from '../parseEmailPayload/parseEmailPayload'
import { fetchGmailAttachment, gmailCall } from './utils/gmailCall/gmailCall'
import { toEmailMessage, type GmailApiThread } from './utils/gmailMessages/gmailMessages'

/** Reads every message in an email thread. */
export async function getEmailThread(props: {
  root: string
  accountId: string
  threadId: string
  fullText?: boolean
}): Promise<{ messages: EmailMessage[] }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const raw = await readFullThread({ account, threadId: props.threadId })
  const messages = await Promise.all(
    (raw.messages ?? []).map(
      async (message) =>
        (await toEmailMessage({ message, account, fullText: props.fullText })).message,
    ),
  )
  return { messages }
}

/**
 * Reads the bytes of one attachment of a message in a thread. `index` counts
 * the message's attachments in the order `getEmailThread` lists them.
 */
export async function getEmailAttachment(props: {
  root: string
  accountId: string
  threadId: string
  messageId: string
  index: number
}): Promise<{ filename: string; mimeType: string; data: Buffer }> {
  const { account } = await findEmailAccount({
    root: props.root,
    accountId: props.accountId,
  })
  const thread = await readFullThread({ account, threadId: props.threadId })
  const message = thread.messages?.find((item) => item.id === props.messageId)
  const { attachment } = message
    ? await findEmailAttachment({
        payload: message.payload,
        raw: message.raw,
        index: props.index,
      })
    : {}
  if (!attachment)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'That attachment is no longer in this email.',
    })
  if (attachment.data)
    return {
      filename: attachment.filename,
      mimeType: attachment.mimeType,
      data: attachment.data,
    }
  const fetched = await fetchGmailAttachment({
    account,
    messageId: props.messageId,
    attachmentId: attachment.attachmentId ?? '',
  })
  if (!fetched.data)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Gmail returned no data for that attachment.',
    })
  return {
    filename: attachment.filename,
    mimeType: attachment.mimeType,
    data: Buffer.from(fetched.data.replace(/-/g, '+').replace(/_/g, '/'), 'base64'),
  }
}

async function readFullThread(props: {
  account: EmailStoredAccount
  threadId: string
}): Promise<GmailApiThread> {
  return gmailCall<GmailApiThread>({
    account: props.account,
    oauth: {
      method: 'GET',
      path: `/threads/${encodeURIComponent(props.threadId)}?format=full`,
    },
    gws: [
      'gmail',
      'users',
      'threads',
      'get',
      '--params',
      JSON.stringify({ userId: 'me', id: props.threadId, format: 'full' }),
    ],
    gog: ['gmail', 'thread', props.threadId, '--json'],
  })
}
