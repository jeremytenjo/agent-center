import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { type EmailStoredAccount } from '../../../../../personalConnections/core/gmailStore/gmailStore'
import { GMAIL_KEYCHAIN_ACCOUNT } from '../../../../../personalConnections/core/gmailKeychain/gmailKeychain'
import { getValidGmailAccessToken } from '../../../../../personalConnections/core/gmailOAuth/gmailOAuth'
import {
  AgentCenterError,
  ERROR_CODES,
} from '../../../../../../core/errors/AgentCenterError'

const runExec = promisify(execFile)

const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me'

const RATE_LIMIT_RETRIES = 3

const RATE_LIMIT_BASE_DELAY_MS = 1_000

const RATE_LIMIT_MAX_DELAY_MS = 8_000

/** Whether a Gmail API failure is a rate or quota limit that is worth retrying after a pause. */
export function isGmailRateLimited(props: { status: number; body: string }): boolean {
  if (props.status === 429) return true
  if (props.status !== 403) return false
  return /rateLimitExceeded|userRateLimitExceeded|quotaExceeded|RATE_LIMIT_EXCEEDED|Quota exceeded/i.test(
    props.body,
  )
}

/** How long to wait before retry `attempt` (0-based), honoring a `Retry-After` header in seconds. */
export function gmailRetryDelayMs(props: {
  attempt: number
  retryAfter: string | null
}): number {
  const seconds = Number(props.retryAfter)
  if (props.retryAfter && Number.isFinite(seconds) && seconds >= 0)
    return Math.min(seconds * 1_000, RATE_LIMIT_MAX_DELAY_MS)
  const base = RATE_LIMIT_BASE_DELAY_MS * 2 ** props.attempt
  return Math.min(base + Math.floor(Math.random() * 250), RATE_LIMIT_MAX_DELAY_MS)
}

async function oauthRequest<T>(props: {
  account: EmailStoredAccount
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  path: string
  body?: unknown
}): Promise<T> {
  const keychainKey =
    props.account.id === 'default' ? GMAIL_KEYCHAIN_ACCOUNT : props.account.id
  const { accessToken } = await getValidGmailAccessToken({ account: keychainKey })
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(`${GMAIL_API}${props.path}`, {
      method: props.method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(props.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(props.body !== undefined ? { body: JSON.stringify(props.body) } : {}),
      signal: AbortSignal.timeout(20_000),
    })
    if (response.ok) {
      // Deletes answer 204 with no body.
      const text = await response.text()
      return (text ? JSON.parse(text) : {}) as T
    }
    const text = await response.text().catch(() => '')
    const rateLimited = isGmailRateLimited({ status: response.status, body: text })
    if (rateLimited && attempt < RATE_LIMIT_RETRIES) {
      await new Promise((resolve) =>
        setTimeout(
          resolve,
          gmailRetryDelayMs({
            attempt,
            retryAfter: response.headers.get('retry-after'),
          }),
        ),
      )
      continue
    }
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: rateLimited
        ? 'Gmail is limiting requests right now. Try again in a minute.'
        : `Gmail API answered ${response.status}: ${text.slice(0, 240)}`,
    })
  }
}

async function runGws<T>(props: {
  account: EmailStoredAccount
  argv: string[]
}): Promise<T> {
  const binary = props.account.binaryPath || 'gws'
  const { stdout } = await runExec(binary, props.argv, {
    timeout: 25_000,
    maxBuffer: 48 * 1024 * 1024,
  })
  const trimmed = stdout.trim()
  if (!trimmed) return {} as T
  return JSON.parse(trimmed) as T
}

async function runGog<T>(props: {
  account: EmailStoredAccount
  argv: string[]
}): Promise<T> {
  const binary = props.account.binaryPath || 'gog'
  const accountFlags = props.account.email ? ['--account', props.account.email] : []
  const { stdout } = await runExec(binary, [...props.argv, ...accountFlags], {
    timeout: 25_000,
    maxBuffer: 48 * 1024 * 1024,
  })
  const trimmed = stdout.trim()
  if (!trimmed) return {} as T
  return JSON.parse(trimmed) as T
}

export async function gmailCall<T>(props: {
  account: EmailStoredAccount
  oauth: { method: 'GET' | 'POST' | 'PUT' | 'DELETE'; path: string; body?: unknown }
  gws: string[]
  gog?: string[]
}): Promise<T> {
  if (props.account.mode === 'oauth') {
    return oauthRequest<T>({
      account: props.account,
      method: props.oauth.method,
      path: props.oauth.path,
      body: props.oauth.body,
    })
  }
  if (props.account.cli === 'gws') {
    return runGws<T>({ account: props.account, argv: props.gws })
  }
  if (props.account.cli === 'gog' && props.gog) {
    return runGog<T>({ account: props.account, argv: props.gog })
  }
  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: `The "${props.account.cli ?? props.account.mode}" connection does not support this email action yet. Connect Gmail via gws or Google OAuth.`,
  })
}

/** One attachment's base64url bytes, for a part Gmail sent only by id. */
export async function fetchGmailAttachment(props: {
  account: EmailStoredAccount
  messageId: string
  attachmentId: string
}): Promise<{ data?: string }> {
  return gmailCall<{ data?: string }>({
    account: props.account,
    oauth: {
      method: 'GET',
      path: `/messages/${encodeURIComponent(props.messageId)}/attachments/${encodeURIComponent(props.attachmentId)}`,
    },
    gws: [
      'gmail',
      'users',
      'messages',
      'attachments',
      'get',
      '--params',
      JSON.stringify({
        userId: 'me',
        messageId: props.messageId,
        id: props.attachmentId,
      }),
    ],
  })
}
