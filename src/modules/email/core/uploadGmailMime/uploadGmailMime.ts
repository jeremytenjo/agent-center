import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { getValidGmailAccessToken } from '../../../personalConnections/core/gmailOAuth/gmailOAuth'
import { GMAIL_KEYCHAIN_ACCOUNT } from '../../../personalConnections/core/gmailKeychain/gmailKeychain'
import { type EmailStoredAccount } from '../../../personalConnections/core/gmailStore/gmailStore'
import { buildGmailMultipartUpload } from '../buildRawEmail/buildRawEmail'

const GMAIL_UPLOAD_API = 'https://gmail.googleapis.com/upload/gmail/v1/users/me'

/** Uploads a raw RFC 2822 MIME message (up to 25 MB attachments) via Gmail OAuth multipart upload. */
export async function uploadGmailMime(props: {
  account: EmailStoredAccount
  mime: string
  threadId?: string
}): Promise<{ id?: string }> {
  const keychainKey =
    props.account.id === 'default' ? GMAIL_KEYCHAIN_ACCOUNT : props.account.id
  const { accessToken } = await getValidGmailAccessToken({ account: keychainKey })
  const upload = buildGmailMultipartUpload({
    mime: props.mime,
    ...(props.threadId ? { threadId: props.threadId } : {}),
  })
  const response = await fetch(`${GMAIL_UPLOAD_API}/messages/send?uploadType=multipart`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': upload.contentType,
    },
    body: upload.body,
    signal: AbortSignal.timeout(60_000),
  })
  if (response.ok) return (await response.json()) as { id?: string }
  const text = await response.text().catch(() => '')
  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: `Gmail upload answered ${response.status}: ${text.slice(0, 240)}`,
  })
}
