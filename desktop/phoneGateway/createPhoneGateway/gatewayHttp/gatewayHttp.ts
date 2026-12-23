import type { ServerResponse, IncomingHttpHeaders, IncomingMessage } from 'node:http'

export const PHONE_COOKIE = 'ac_phone'

/** A project's or the Personal Assistant's API behind the gateway. */
export const scopedApiPath = /^\/(p\/[^/]+|personal)\/api(\/|$)/

/** Headers a phone request may not carry to a project server. */
export const droppedRequestHeaders = new Set([
  'cookie',
  'host',
  'origin',
  'referer',
  'connection',
  'x-ac-provider-scope',
])

export type Project = { name: string; path: string; available: boolean }

/**
 * Remote images are allowed because email bodies render in sandboxed srcdoc
 * frames, which inherit this policy: without it, logos and inline pictures in
 * HTML email never load. Images cannot run code, and scripts, frames and
 * connections stay same-origin. `media-src blob:` lets attachment previews
 * play audio and video from a Blob.
 */
export const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
}

export function sendJson(response: ServerResponse, status: number, body: unknown): true {
  response.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  })
  response.end(JSON.stringify(body))
  return true
}

export const sendError = (
  response: ServerResponse,
  status: number,
  message: string,
  code?: string,
): true => sendJson(response, status, { error: { message, ...(code ? { code } : {}) } })

/** The UI recognizes this code and shows its "Open on your Mac" notice. */
export const MAC_ONLY = 'MAC_ONLY'

export const macOnlyMessage = 'This action is only available on your Mac.'

export function readCookie(headers: IncomingHttpHeaders): string | undefined {
  return (headers.cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${PHONE_COOKIE}=`))
    ?.slice(PHONE_COOKIE.length + 1)
}

/**
 * A request that changes something must come from the phone app's own page.
 * The cookie is SameSite=Strict as well; this also stops a page on another
 * tailnet host from posting to the gateway.
 */
export function isSameOrigin(request: IncomingMessage): boolean {
  const site = request.headers['sec-fetch-site']
  if (typeof site === 'string') return site === 'same-origin'
  const origin = request.headers.origin
  if (!origin) return false
  const host = request.headers['x-forwarded-host'] ?? request.headers.host
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

export async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).length
    if (size > 16_384) throw new Error('Request body too large.')
    chunks.push(chunk as Buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}
