import { publishingTransport } from '../publishingAdapters/publishingTransport/publishingTransport'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { z } from 'zod'
import {
  PublishingFailure,
  type PublishingOAuth,
} from '../publishingAdapters/publishingAdapters'
import { storedPublishingCredential } from '../publishingCredentials/publishingCredentials'

export const publishingOauthRedirect = 'http://127.0.0.1:39178/agent-center-publishing'

export async function exchangePublishingOAuth(props: {
  config: PublishingOAuth
  clientId: string
  code?: string
  verifier?: string
  refreshToken?: string
  previousScopes?: string[]
}) {
  const body = new URLSearchParams({
    client_id: props.clientId,
    ...(props.refreshToken
      ? { grant_type: 'refresh_token', refresh_token: props.refreshToken }
      : {
          grant_type: 'authorization_code',
          code: props.code ?? '',
          code_verifier: props.verifier ?? '',
          redirect_uri: publishingOauthRedirect,
        }),
  })
  const response = await fetch(props.config.tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(props.config.clientAuthentication === 'basic'
        ? {
            Authorization:
              'Basic ' + Buffer.from(props.clientId + ':').toString('base64'),
          }
        : {}),
      ...props.config.tokenHeaders,
    },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  }).catch(() => undefined)
  if (!response?.ok)
    throw new PublishingFailure(
      'auth',
      'The provider could not authorize this account. Check the OAuth app configuration or reconnect.',
    )
  try {
    const schema = z.object({
      access_token: z.string(),
      refresh_token: z.string().optional(),
      expires_in: z
        .number()
        .int()
        .positive()
        .max(366 * 86400),
      scope: z.string().max(2000).optional(),
      token_type: z.string().toLowerCase().pipe(z.literal('bearer')),
    })

    const { data: token } = await publishingTransport().parse({ response, schema })
    return {
      credential: storedPublishingCredential.parse({
        accessToken: token.access_token,
        refreshToken: token.refresh_token ?? props.refreshToken,
        clientId: props.clientId,
        scopes: token.scope?.split(/\s+/).filter(Boolean) ?? props.previousScopes,
        expiresAt: Date.now() + token.expires_in * 1000,
      }),
    }
  } catch {
    throw new PublishingFailure(
      'auth',
      'The provider returned an invalid OAuth token response.',
    )
  }
}

export async function publishingOAuth(props: {
  config: PublishingOAuth
  clientId: string
  media: boolean
  openBrowser: (url: string) => Promise<void>
}) {
  if (!/^[a-zA-Z0-9._-]{6,180}$/.test(props.clientId))
    throw new PublishingFailure(
      'auth',
      'Enter the public client ID from your developer app.',
    )
  const redirect = new URL(publishingOauthRedirect)
  const verifier = randomBytes(32).toString('base64url')
  const state = randomBytes(32).toString('base64url')
  const url = new URL(props.config.authorizationUrl)
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: props.clientId,
    redirect_uri: redirect.href,
    state,
    scope: [
      ...props.config.scopes,
      ...(props.media ? (props.config.mediaScopes ?? []) : []),
    ].join(' '),
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    ...props.config.authorizationParams,
  }).toString()
  const server = createServer()
  try {
    const code = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(
        () => fail('OAuth authorization expired. Start again from Publishing.'),
        180_000,
      )
      function fail(message: string) {
        clearTimeout(timer)
        reject(new PublishingFailure('auth', message))
      }
      server.once('error', () =>
        fail(
          'Could not start the local OAuth callback. Check that port 39178 is available.',
        ),
      )
      server.on('request', (request, response) => {
        let callback: URL | undefined
        try {
          if ((request.url?.length ?? 0) <= 8192)
            callback = new URL(request.url ?? '/', redirect.origin)
        } catch {}

        response.setHeader('Cache-Control', 'no-store')
        response.setHeader('Content-Type', 'text/plain; charset=utf-8')
        response.setHeader('Referrer-Policy', 'no-referrer')
        response.setHeader('Connection', 'close')
        if (
          request.method !== 'GET' ||
          request.headers.host !== redirect.host ||
          !callback ||
          callback.origin !== redirect.origin ||
          callback.pathname !== redirect.pathname ||
          callback.searchParams.get('state') !== state
        ) {
          response.writeHead(400).end('Invalid publishing authorization callback.')
          return
        }
        const code = callback.searchParams.get('code')
        clearTimeout(timer)
        if (callback.searchParams.has('error') || !code || code.length > 4096) {
          response
            .writeHead(400)
            .end('Authorization was declined. Return to Agent Center.')
          fail('Authorization was declined by the provider or user.')
          return
        }
        response.writeHead(200).end('Authorization received. Return to Agent Center.')
        resolve(code)
      })
      server.listen(Number(redirect.port), redirect.hostname, () => {
        void props
          .openBrowser(url.href)
          .catch(() => fail('Could not open the provider authorization page.'))
      })
    })
    return await exchangePublishingOAuth({
      config: props.config,
      clientId: props.clientId,
      code,
      verifier,
    })
  } finally {
    server.close()
    server.closeAllConnections()
  }
}
