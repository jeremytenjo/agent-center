import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import type { EmailDraft, SaveEmailDraftInput } from '../../../../schemas/email.schema'
import type { EmailStoredAccount } from '../../../personalConnections/core/gmailStore/gmailStore'
import { buildRawEmail } from '../buildRawEmail/buildRawEmail'
import { findEmailAccount } from '../emailAccounts/emailAccounts'
import { findEmailAttachment } from '../parseEmailPayload/parseEmailPayload'
import {
  fetchGmailAttachment,
  gmailCall,
} from '../emailOperations/utils/gmailCall/gmailCall'
import {
  toEmailMessage,
  type GmailApiMessage,
} from '../emailOperations/utils/gmailMessages/gmailMessages'

type GmailDraft = { id: string; message?: GmailApiMessage }

/** Gmail's JSON endpoints take at most 5 MB, so a raw message must stay below it. */
const DRAFT_RAW_LIMIT = 4_500_000
/** How many drafts to look through for the one in a thread. */
const DRAFT_SEARCH_PAGES = 4

const params = (value: Record<string, unknown>) =>
  JSON.stringify({ userId: 'me', ...value })
const header = (message: GmailApiMessage, name: string) =>
  message.payload?.headers?.find((item) => item.name?.toLowerCase() === name)?.value ?? ''

/** Creates a Gmail draft, or replaces the message of the draft `draftId` names. */
export async function saveEmailDraft(
  props: { root: string } & SaveEmailDraftInput,
): Promise<{ draftId: string }> {
  const { account } = await findEmailAccount(props)
  const { raw } = buildRawEmail({
    to: props.to ?? '',
    ...(props.cc ? { cc: props.cc } : {}),
    ...(props.bcc ? { bcc: props.bcc } : {}),
    subject: props.subject ?? '',
    body: props.body,
    ...(props.attachments?.length ? { attachments: props.attachments } : {}),
  })
  if (raw.length > DRAFT_RAW_LIMIT)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message:
        'These attachments are too large to save as a draft. Remove some or send it.',
    })
  const body = { ...(props.draftId ? { id: props.draftId } : {}), message: { raw } }
  const saved = await gmailCall<{ id?: string }>({
    account,
    oauth: props.draftId
      ? { method: 'PUT', path: `/drafts/${encodeURIComponent(props.draftId)}`, body }
      : { method: 'POST', path: '/drafts', body },
    gws: [
      'gmail',
      'users',
      'drafts',
      props.draftId ? 'update' : 'create',
      '--params',
      params(props.draftId ? { id: props.draftId } : {}),
      '--json',
      JSON.stringify(body),
    ],
  })
  const draftId = saved.id ?? props.draftId
  if (!draftId)
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: 'Gmail did not return the saved draft.',
    })
  return { draftId }
}

async function findDraftId(account: EmailStoredAccount, threadId: string) {
  let pageToken: string | undefined
  for (let page = 0; page < DRAFT_SEARCH_PAGES; page += 1) {
    const query = new URLSearchParams({
      maxResults: '100',
      ...(pageToken ? { pageToken } : {}),
    })
    const listed = await gmailCall<{ drafts?: GmailDraft[]; nextPageToken?: string }>({
      account,
      oauth: { method: 'GET', path: `/drafts?${query}` },
      gws: [
        'gmail',
        'users',
        'drafts',
        'list',
        '--params',
        params({ maxResults: 100, ...(pageToken ? { pageToken } : {}) }),
      ],
    })
    const match = listed.drafts?.find((draft) => draft.message?.threadId === threadId)
    if (match) return match.id
    pageToken = listed.nextPageToken
    if (!pageToken) break
  }
  throw new AgentCenterError({
    code: ERROR_CODES.conflict,
    message: 'This draft is no longer in Gmail.',
  })
}

async function draftAttachments(account: EmailStoredAccount, message: GmailApiMessage) {
  const { message: parsed } = await toEmailMessage({ message, account, fullText: true })
  const files = await Promise.all(
    parsed.attachments.map(async (_, index) => {
      const { attachment } = await findEmailAttachment({
        payload: message.payload,
        raw: message.raw,
        index,
      })
      if (!attachment) return null
      const fetched = attachment.data
        ? null
        : await fetchGmailAttachment({
            account,
            messageId: message.id,
            attachmentId: attachment.attachmentId ?? '',
          })
      // Gmail sends base64url without padding; the composer reads standard base64.
      const data = attachment.data
        ? attachment.data.toString('base64')
        : fetched?.data && Buffer.from(fetched.data, 'base64url').toString('base64')
      return data
        ? {
            filename: attachment.filename,
            mimeType: attachment.mimeType,
            dataBase64: data,
          }
        : null
    }),
  )
  return { parsed, attachments: files.filter((file) => file !== null) }
}

/** Reads the Gmail draft in a thread, with its attachments, to edit in the composer. */
export async function openEmailDraft(props: {
  root: string
  accountId: string
  threadId: string
}): Promise<EmailDraft> {
  const { account } = await findEmailAccount(props)
  const draftId = await findDraftId(account, props.threadId)
  const draft = await gmailCall<GmailDraft>({
    account,
    oauth: { method: 'GET', path: `/drafts/${encodeURIComponent(draftId)}?format=full` },
    gws: [
      'gmail',
      'users',
      'drafts',
      'get',
      '--params',
      params({ id: draftId, format: 'full' }),
    ],
  })
  if (!draft.message)
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message: 'This draft is no longer in Gmail.',
    })
  const { parsed, attachments } = await draftAttachments(account, draft.message)
  return {
    draftId,
    to: parsed.to,
    cc: parsed.cc ?? '',
    bcc: header(draft.message, 'bcc'),
    // An empty subject reads back as the "(no subject)" placeholder.
    subject: header(draft.message, 'subject'),
    body: parsed.body,
    attachments,
  }
}

/** Deletes a Gmail draft, such as one that was just sent. */
export async function deleteEmailDraft(props: {
  root: string
  accountId: string
  draftId: string
}): Promise<{ deleted: true }> {
  const { account } = await findEmailAccount(props)
  await gmailCall<unknown>({
    account,
    oauth: { method: 'DELETE', path: `/drafts/${encodeURIComponent(props.draftId)}` },
    gws: [
      'gmail',
      'users',
      'drafts',
      'delete',
      '--params',
      params({ id: props.draftId }),
    ],
  })
  return { deleted: true }
}
