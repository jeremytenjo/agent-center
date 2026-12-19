import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

import { getGmailProfile } from '../gmailClient/gmailClient'
import {
  readGmailTokens,
  writeGmailTokens,
  type GmailTokens,
} from '../gmailKeychain/gmailKeychain'

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
export const GMAIL_MODIFY_SCOPE =
  'https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send'
/** Read-only access to saved and "other" contacts, for To field suggestions. */
export const GOOGLE_CONTACTS_SCOPE =
  'https://www.googleapis.com/auth/contacts.readonly https://www.googleapis.com/auth/contacts.other.readonly'

const OAUTH_TIMEOUT_MS = 180_000
const REFRESH_BUFFER_MS = 60_000

const base64url = (buffer: Buffer): string =>
  buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const callbackHtml = (props: { title: string; body: string }): string =>
  `<!doctype html><meta charset="utf-8"><title>${props.title}</title><body style="font-family:-apple-system,sans-serif;max-width:420px;margin:80px auto;padding:0 20px;color:#111"><h2>${props.title}</h2><p>${props.body}</p></body>`

/**
 * Runs a desktop Google OAuth 2.0 + PKCE loopback flow with strictly
 * `gmail.readonly` scope. Returns tokens + signed-in email address.
 */
export async function runGmailOAuth(props: {
  clientId: string
  clientSecret?: string
  scope?: string
  openBrowser: (url: string) => Promise<void> | void
  signal?: AbortSignal
}): Promise<{ tokens: GmailTokens; email: string }> {
  const verifier = base64url(randomBytes(32))
  const challenge = base64url(createHash('sha256').update(verifier).digest())
  const state = base64url(randomBytes(24))

  let redirectUri = ''
  const code = await new Promise<string>((resolve, reject) => {
    if (props.signal?.aborted) {
      reject(new Error('Gmail sign-in was cancelled.'))
      return
    }
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== '/callback') {
        response.writeHead(404)
        response.end()
        return
      }
      const returnedState = url.searchParams.get('state')
      const error = url.searchParams.get('error')
      const authCode = url.searchParams.get('code')
      if (error || !authCode || returnedState !== state) {
        response.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' })
        response.end(
          callbackHtml({
            title: 'Gmail connection cancelled',
            body: 'You can close this tab and return to Agent Center.',
          }),
        )
        finish(
          new Error(error ? `Google OAuth error: ${error}` : 'Invalid OAuth callback.'),
        )
        return
      }
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      response.end(
        callbackHtml({
          title: 'Gmail connected',
          body: 'You can close this tab and return to Agent Center.',
        }),
      )
      finish(null, authCode)
    })

    let settled = false
    const timer = setTimeout(() => {
      finish(new Error('Gmail sign-in timed out after 3 minutes.'))
    }, OAUTH_TIMEOUT_MS)

    const finish = (err: Error | null, authCode?: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      props.signal?.removeEventListener('abort', onAbort)
      server.close()
      if (err) reject(err)
      else resolve(authCode!)
    }

    const onAbort = () => finish(new Error('Gmail sign-in was cancelled.'))
    props.signal?.addEventListener('abort', onAbort, { once: true })

    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as AddressInfo).port
      redirectUri = `http://127.0.0.1:${port}/callback`
      const params = new URLSearchParams({
        client_id: props.clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: props.scope ?? GMAIL_READONLY_SCOPE,
        access_type: 'offline',
        prompt: 'consent',
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      })
      void Promise.resolve(props.openBrowser(`${GOOGLE_AUTH_URL}?${params}`)).catch(
        (err) => finish(err instanceof Error ? err : new Error(String(err))),
      )
    })
    server.on('error', (err) => finish(err))
  })

  const tokenParams = new URLSearchParams({
    code,
    client_id: props.clientId,
    ...(props.clientSecret ? { client_secret: props.clientSecret } : {}),
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
    code_verifier: verifier,
  })
  const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenParams,
    signal: AbortSignal.timeout(20_000),
  })
  const tokenJson = (await tokenResponse.json().catch(() => ({}))) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    error_description?: string
    error?: string
  }
  if (!tokenResponse.ok || !tokenJson.access_token || !tokenJson.refresh_token)
    throw new Error(
      tokenJson.error_description ??
        tokenJson.error ??
        `Google token exchange failed (${tokenResponse.status}).`,
    )
  const tokens: GmailTokens = {
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token,
    expiresAt: Date.now() + (tokenJson.expires_in ?? 3600) * 1000,
    clientId: props.clientId,
    ...(props.clientSecret ? { clientSecret: props.clientSecret } : {}),
  }
  const { email } = await getGmailProfile({ accessToken: tokens.accessToken })
  return { tokens, email }
}

/** Returns a fresh Gmail access token from Keychain, refreshing if expired. */
export async function getValidGmailAccessToken(
  props: { account?: string } = {},
): Promise<{ accessToken: string }> {
  const { tokens } = await readGmailTokens({ account: props.account })
  if (!tokens) throw new Error('Gmail is not connected. Connect it in Email.')
  if (tokens.expiresAt - Date.now() > REFRESH_BUFFER_MS)
    return { accessToken: tokens.accessToken }

  const params = new URLSearchParams({
    client_id: tokens.clientId,
    ...(tokens.clientSecret ? { client_secret: tokens.clientSecret } : {}),
    refresh_token: tokens.refreshToken,
    grant_type: 'refresh_token',
  })
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params,
    signal: AbortSignal.timeout(20_000),
  })
  const json = (await response.json().catch(() => ({}))) as {
    access_token?: string
    expires_in?: number
    error_description?: string
    error?: string
  }
  if (!response.ok || !json.access_token)
    throw new Error(
      json.error_description ??
        json.error ??
        `Could not refresh Gmail token (${response.status}). Reconnect Gmail in Email.`,
    )
  const updated: GmailTokens = {
    ...tokens,
    accessToken: json.access_token,
    expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
  }
  await writeGmailTokens({ tokens: updated, account: props.account })
  return { accessToken: updated.accessToken }
}
