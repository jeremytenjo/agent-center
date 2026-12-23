import {
  createServer,
  request as httpRequest,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'
import { connect as netConnect } from 'node:net'

import { PERSONAL_NOTIFICATION_SOURCE } from '../../../src/core/agents/notifications/notifications'
import { EMAIL_NOTIFICATION_SOURCE } from '../../../src/modules/email/core/emailNotifications/emailNotifications'
import {
  isPersonalPhoneApiRequestAllowed,
  isPhoneApiRequestAllowed,
} from '../../../src/modules/phoneAccess/core/phoneApiAccess/phoneApiAccess'
import { phoneCapabilities } from '../../../src/modules/phoneAccess/core/phoneCapabilities/phoneCapabilities'
import { phonePageUrl } from '../../../src/modules/phoneAccess/core/phoneUrls/phoneUrls'
import { phonePushSubscriptionSchema } from '../../../src/modules/phoneAccess/core/phonePushSubscription/phonePushSubscription'
import { pushRoute } from '../../../src/modules/phoneAccess/core/phonePushEvents/phonePushEvents'
import { phoneProjectId } from '../../../src/modules/phoneAccess/server/phoneProjectId/phoneProjectId'
import { type PhoneDevices } from '../../../src/modules/phoneAccess/server/phoneDevices/phoneDevices'
import { type PhonePairingCodes } from '../../../src/modules/phoneAccess/server/phonePairing/phonePairing'
import type {
  HostNotification,
  HostNotificationList,
  NotificationRefresh,
} from '../../notifications/notificationProtocol'
import { servePhoneStatic } from '../servePhoneStatic/servePhoneStatic'
import {
  acceptedEncoding,
  compressibleAnswer,
  createEncoder,
} from '../compression/compression'

export const PHONE_COOKIE = 'ac_phone'

/** A project's or the Personal Assistant's API behind the gateway. */
const scopedApiPath = /^\/(p\/[^/]+|personal)\/api(\/|$)/

/** How long a foreground presence heartbeat keeps pushes quiet for that phone. */
export const PHONE_PRESENCE_TTL_MS = 25_000

/** Headers a phone request may not carry to a project server. */
const droppedRequestHeaders = new Set([
  'cookie',
  'host',
  'origin',
  'referer',
  'connection',
  'x-ac-provider-scope',
])

type Project = { name: string; path: string; available: boolean }

/**
 * Remote images are allowed because email bodies render in sandboxed srcdoc
 * frames, which inherit this policy: without it, logos and inline pictures in
 * HTML email never load. Images cannot run code, and scripts, frames and
 * connections stay same-origin. `media-src blob:` lets attachment previews
 * play audio and video from a Blob.
 */
const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  })
  response.end(JSON.stringify(body))
}

const sendError = (
  response: ServerResponse,
  status: number,
  message: string,
  code?: string,
): void => sendJson(response, status, { error: { message, ...(code ? { code } : {}) } })

/** The UI recognizes this code and shows its "Open on your Mac" notice. */
const MAC_ONLY = 'MAC_ONLY'
const macOnlyMessage = 'This action is only available on your Mac.'

function readCookie(headers: IncomingHttpHeaders): string | undefined {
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
function isSameOrigin(request: IncomingMessage): boolean {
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

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).length
    if (size > 16_384) throw new Error('Request body too large.')
    chunks.push(chunk as Buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

/**
 * The phone gateway: one loopback HTTP server that `tailscale serve` exposes
 * over HTTPS. It serves the phone app, pairs phones, and passes a paired
 * phone's allowed API requests to the project's server. It never forwards
 * the desktop host token.
 */
export function createPhoneGateway(props: {
  port: number
  staticDirectory: string
  devices: PhoneDevices
  pairing: PhonePairingCodes
  projects: () => Project[]
  /** Personal Assistant's global workspace root, served under `/personal/api/*`. */
  personalRoot?: () => string
  serverFor: (
    directory: string,
  ) => Promise<{ url: string; holdStream?: () => () => void }>
  /** The VAPID public key phones subscribe with. */
  pushPublicKey: () => string
  /** The project's logo as a `data:` URL, when it has one. */
  projectLogo?: (directory: string) => Promise<string | undefined>
  /** Shared host notification inbox, exposed to paired phones with opaque source ids. */
  notifications?: {
    list: (options: {
      includeArchived: boolean
      refresh: NotificationRefresh
    }) => Promise<HostNotificationList>
    markRead: (options: {
      items?: { projectPath: string; id: string }[]
    }) => Promise<void>
    archive: (options: {
      archived: boolean
      items?: { projectPath: string; id: string }[]
    }) => Promise<void>
  }
  /** Optional host update status and apply trigger for the phone Settings page. */
  hostUpdate?: {
    status: () => Promise<{
      available: boolean
      preparing: boolean
      phase: 'idle' | 'preparing' | 'waiting' | 'failed'
      reason?: string
      message?: string
      currentCommit?: string
    }>
    apply: () => Promise<void>
  }
  /** Optional clock override for tests. */
  now?: () => number
  reportError: (error: unknown) => void
}) {
  let failedPairings = 0
  const activeDevices = new Map<string, number>()
  const currentTime = (): number => (props.now ? props.now() : Date.now())

  const projectById = (id: string): Project | undefined =>
    props
      .projects()
      .find((project) => phoneProjectId({ directory: project.path }).id === id)

  const toPhoneNotification = (item: HostNotification) => {
    const isEmail =
      item.kind === 'email' || item.projectPath === EMAIL_NOTIFICATION_SOURCE
    const isPersonal =
      item.projectPath === PERSONAL_NOTIFICATION_SOURCE ||
      ('isPersonal' in item && item.isPersonal === true)
    const sourceId = isEmail
      ? 'email'
      : isPersonal
        ? 'personal'
        : phoneProjectId({ directory: item.projectPath }).id
    const route = isEmail
      ? item.kind === 'email'
        ? pushRoute({
            email: { accountId: item.emailAccountId, threadId: item.emailThreadId },
          })
        : { url: phonePageUrl({ kind: 'email' }), tag: `email:${item.id}` }
      : isPersonal
        ? pushRoute({
            personal: true,
            ...('conversationId' in item && item.conversationId
              ? { conversationId: item.conversationId }
              : {}),
          })
        : 'conversationId' in item && item.conversationId && !item.featureId
          ? pushRoute({ projectId: sourceId, conversationId: item.conversationId })
          : pushRoute({
              projectId: sourceId,
              feature: {
                featureId: item.featureId,
                ...('agentId' in item && item.agentId ? { agentId: item.agentId } : {}),
              },
            })
    return {
      id: item.id,
      sourceId,
      kind: item.kind,
      title: item.title,
      ...(item.body ? { body: item.body } : {}),
      projectName: item.projectName,
      url: route.url,
      createdAt: item.createdAt,
      ...(item.readAt ? { readAt: item.readAt } : {}),
      ...(item.archivedAt ? { archivedAt: item.archivedAt } : {}),
    }
  }

  const resolveNotificationItems = (
    raw: unknown,
  ): { projectPath: string; id: string }[] | undefined => {
    if (!Array.isArray(raw)) return undefined
    const resolved: { projectPath: string; id: string }[] = []
    raw.forEach((entry) => {
      if (!entry || typeof entry !== 'object') return
      const { sourceId, id } = entry as { sourceId?: unknown; id?: unknown }
      if (typeof sourceId !== 'string' || typeof id !== 'string' || !id) return
      if (sourceId === 'email') {
        resolved.push({ projectPath: EMAIL_NOTIFICATION_SOURCE, id })
        return
      }
      if (sourceId === 'personal') {
        resolved.push({ projectPath: PERSONAL_NOTIFICATION_SOURCE, id })
        return
      }
      const project = projectById(sourceId)
      if (project) resolved.push({ projectPath: project.path, id })
    })
    return resolved
  }

  const proxy = async (input: {
    request: IncomingMessage
    response: ServerResponse
    project: Project
    apiPath: string
    search: string
    globalProviderScope?: boolean
  }): Promise<void> => {
    const { request, response } = input
    const server = await props.serverFor(input.project.path)
    const target = new URL(input.apiPath + input.search, server.url)
    const headers = Object.fromEntries(
      Object.entries(request.headers).filter(
        ([name]) =>
          !droppedRequestHeaders.has(name) &&
          !name.startsWith('x-forwarded-') &&
          !name.startsWith('x-agent-center-') &&
          !name.startsWith('tailscale-'),
      ),
    )
    const release = input.apiPath === '/api/events' ? server.holdStream?.() : undefined
    const upstream = httpRequest(
      target,
      {
        method: request.method,
        headers: {
          ...headers,
          host: target.host,
          ...(input.globalProviderScope ? { 'x-ac-provider-scope': 'global' } : {}),
        },
      },
      (answer) => {
        const { 'set-cookie': _cookie, ...answerHeaders } = answer.headers
        const encoding = compressibleAnswer({
          statusCode: answer.statusCode,
          headers: answer.headers,
        })
          ? acceptedEncoding(request.headers['accept-encoding'])
          : null
        if (!encoding) {
          response.writeHead(answer.statusCode ?? 502, answerHeaders)
          answer.pipe(response)
          return
        }
        const { 'content-length': _length, ...rest } = answerHeaders
        response.writeHead(answer.statusCode ?? 502, {
          ...rest,
          'content-encoding': encoding,
          vary: 'Accept-Encoding',
        })
        const encoder = createEncoder(encoding)
        encoder.on('error', () => response.destroy())
        answer.pipe(encoder).pipe(response)
      },
    )
    upstream.on('error', () => {
      if (!response.headersSent)
        sendError(response, 502, 'The project server did not answer.')
      else response.destroy()
    })
    response.on('close', () => {
      release?.()
      upstream.destroy()
    })
    request.pipe(upstream)
  }

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    Object.entries(securityHeaders).forEach(([name, value]) =>
      response.setHeader(name, value),
    )
    const url = new URL(request.url ?? '/', 'http://gateway')
    const method = request.method ?? 'GET'
    if (method !== 'GET' && method !== 'HEAD' && !isSameOrigin(request))
      return sendError(response, 403, 'Cross-origin requests are not allowed.')
    const { device } = props.devices.verify({ token: readCookie(request.headers) })

    if (url.pathname === '/gateway/session' && method === 'GET')
      return sendJson(response, 200, {
        paired: Boolean(device),
        ...(device ? { device: { name: device.name } } : {}),
      })

    if (url.pathname === '/gateway/pair' && method === 'POST') {
      const body = (await readJsonBody(request).catch(() => ({}))) as {
        code?: unknown
        name?: unknown
      }
      if (!props.pairing.redeem({ code: body.code }).redeemed) {
        // The code is too long to guess; this only stops a scan from running forever.
        if (++failedPairings >= 20) props.pairing.cancel()
        return sendError(
          response,
          401,
          'This pairing code is not valid. Show a new QR code in Agent Center settings.',
        )
      }
      failedPairings = 0
      const name = typeof body.name === 'string' ? body.name : 'Phone'
      const { token } = props.devices.add({ name })
      response.setHeader(
        'Set-Cookie',
        `${PHONE_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000`,
      )
      return sendJson(response, 200, { paired: true })
    }

    // The app's pages (`/`, `/p/<id>/`, `/personal/`) hold no data and are
    // served before pairing; the gateway endpoints and every API need a paired phone.
    const isApi = url.pathname.startsWith('/gateway/') || scopedApiPath.test(url.pathname)
    if (isApi && !device)
      return sendError(response, 401, 'Pair this phone with Agent Center first.')

    if (url.pathname === '/gateway/push' && device) {
      if (method === 'GET')
        return sendJson(response, 200, {
          publicKey: props.pushPublicKey(),
          subscribed: Boolean(device.push),
        })
      if (method === 'POST') {
        const body = (await readJsonBody(request).catch(() => ({}))) as {
          subscription?: unknown
        }
        const parsed = phonePushSubscriptionSchema.safeParse(body.subscription)
        if (!parsed.success)
          return sendError(response, 400, 'This browser’s push service is not supported.')
        props.devices.setPush({ id: device.id, subscription: parsed.data })
        return sendJson(response, 200, { subscribed: true })
      }
      if (method === 'DELETE') {
        props.devices.setPush({ id: device.id, subscription: null })
        return sendJson(response, 200, { subscribed: false })
      }
    }

    if (url.pathname === '/gateway/presence' && method === 'POST' && device) {
      const body = (await readJsonBody(request).catch(() => ({}))) as {
        active?: unknown
      }
      if (body.active === true) activeDevices.set(device.id, currentTime())
      else activeDevices.delete(device.id)
      return sendJson(response, 200, { active: body.active === true })
    }

    if (url.pathname === '/gateway/notifications' && method === 'GET' && device) {
      if (!props.notifications)
        return sendJson(response, 200, { notifications: [], unreadCount: 0 })
      const includeArchived = url.searchParams.get('includeArchived') === '1'
      const refreshParam = url.searchParams.get('refresh')
      const refresh =
        refreshParam === '1' ? true : refreshParam === 'activity' ? 'background' : false
      const view = await props.notifications.list({ includeArchived, refresh })
      return sendJson(response, 200, {
        notifications: view.notifications.map(toPhoneNotification),
        unreadCount: view.unreadCount,
      })
    }

    if (url.pathname === '/gateway/notifications/read' && method === 'POST' && device) {
      if (props.notifications) {
        const body = (await readJsonBody(request).catch(() => ({}))) as {
          items?: unknown
        }
        const items = resolveNotificationItems(body.items)
        await props.notifications.markRead(items ? { items } : {})
      }
      return sendJson(response, 200, { ok: true })
    }

    if (
      url.pathname === '/gateway/notifications/archive' &&
      method === 'POST' &&
      device
    ) {
      if (props.notifications) {
        const body = (await readJsonBody(request).catch(() => ({}))) as {
          archived?: unknown
          items?: unknown
        }
        const items = resolveNotificationItems(body.items)
        await props.notifications.archive({
          archived: body.archived !== false,
          ...(items ? { items } : {}),
        })
      }
      return sendJson(response, 200, { ok: true })
    }

    if (url.pathname === '/gateway/capabilities' && method === 'GET')
      return sendJson(response, 200, phoneCapabilities())

    if (url.pathname === '/gateway/host-update' && device) {
      if (method === 'GET') {
        const status = props.hostUpdate
          ? await props.hostUpdate.status()
          : { available: false, preparing: false, phase: 'idle' as const }
        return sendJson(response, 200, status)
      }
      if (method === 'POST') {
        if (!props.hostUpdate)
          return sendError(response, 404, 'Host updates are not available.')
        try {
          await props.hostUpdate.apply()
          return sendJson(response, 200, { ok: true })
        } catch (reason) {
          return sendError(
            response,
            409,
            reason instanceof Error ? reason.message : String(reason),
          )
        }
      }
    }

    if (url.pathname === '/gateway/projects' && method === 'GET')
      return sendJson(response, 200, {
        projects: props.projects().map((project) => ({
          id: phoneProjectId({ directory: project.path }).id,
          name: project.name,
          available: project.available,
        })),
      })

    const logoRequest = /^\/gateway\/projects\/([a-f0-9]{16})\/logo$/.exec(url.pathname)
    if (logoRequest && method === 'GET') {
      const project = projectById(logoRequest[1])
      const logo = project?.available
        ? await props.projectLogo?.(project.path).catch(() => undefined)
        : undefined
      const image = logo ? /^data:([\w./+-]+);base64,(.*)$/.exec(logo) : null
      if (!image) return sendError(response, 404, 'This project has no logo.')
      response.writeHead(200, {
        'Content-Type': image[1],
        'Cache-Control': 'private, max-age=300',
        // An SVG logo is shown as an image, never as a document that runs code.
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      })
      return response.end(Buffer.from(image[2], 'base64'))
    }

    const projectRequest = /^\/p\/([a-f0-9]{16})(\/api\/.*)$/.exec(url.pathname)
    if (projectRequest) {
      const project = projectById(projectRequest[1])
      if (!project?.available)
        return sendError(response, 404, 'This project is not available.')
      if (!isPhoneApiRequestAllowed({ method, pathname: projectRequest[2] }).allowed)
        return sendError(response, 403, macOnlyMessage, MAC_ONLY)
      return proxy({
        request,
        response,
        project,
        apiPath: projectRequest[2],
        search: url.search,
      })
    }

    const personalRequest = /^\/personal(\/api\/.*)$/.exec(url.pathname)
    if (personalRequest) {
      const root = props.personalRoot?.()
      if (!root) return sendError(response, 404, 'Personal Assistant is not available.')
      if (
        !isPersonalPhoneApiRequestAllowed({ method, pathname: personalRequest[1] })
          .allowed
      )
        return sendError(response, 403, macOnlyMessage, MAC_ONLY)
      return proxy({
        request,
        response,
        project: { name: 'Personal Assistant', path: root, available: true },
        apiPath: personalRequest[1],
        search: url.search,
        globalProviderScope: true,
      })
    }

    if (isApi) return sendError(response, 404, 'Not found.')
    if (method !== 'GET' && method !== 'HEAD')
      return sendError(response, 405, 'Not allowed.')
    servePhoneStatic({
      directory: props.staticDirectory,
      pathname: url.pathname,
      response,
      encoding: acceptedEncoding(request.headers['accept-encoding']),
    })
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      props.reportError(error)
      if (!response.headersSent)
        sendError(
          response,
          503,
          error instanceof Error ? error.message : 'The phone gateway failed.',
        )
      else response.destroy()
    })
  })

  server.on('upgrade', (request, socket, head) => {
    void (async () => {
      const url = new URL(request.url ?? '/', 'http://gateway')
      const { device } = props.devices.verify({ token: readCookie(request.headers) })
      if (!device || !isSameOrigin(request)) {
        socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
        return
      }
      const match = /^\/p\/([a-f0-9]{16})(\/api\/workspace\/terminal)$/.exec(url.pathname)
      if (!match) {
        socket.end('HTTP/1.1 404 Not Found\r\n\r\n')
        return
      }
      if (!isPhoneApiRequestAllowed({ method: 'GET', pathname: match[2] }).allowed) {
        socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
        return
      }
      const project = projectById(match[1])
      if (!project?.available) {
        socket.end('HTTP/1.1 404 Not Found\r\n\r\n')
        return
      }
      const serverInfo = await props.serverFor(project.path)
      const target = new URL(match[2] + url.search, serverInfo.url)
      const release = serverInfo.holdStream?.()
      const upstream = netConnect(Number(target.port) || 80, target.hostname, () => {
        const forwardedHeaders = Object.entries(request.headers)
          .filter(
            ([name]) =>
              !droppedRequestHeaders.has(name) &&
              !name.startsWith('x-forwarded-') &&
              !name.startsWith('x-agent-center-') &&
              !name.startsWith('tailscale-'),
          )
          .map(([name, value]) =>
            Array.isArray(value)
              ? value.map((item) => `${name}: ${item}`).join('\r\n')
              : `${name}: ${value ?? ''}`,
          )
        // The phone's Origin and Connection are dropped above. The upgrade
        // needs `Connection: Upgrade`, and the terminal accepts only a loopback
        // origin matching its host; the gateway already checked the device and
        // the phone's same-origin request.
        upstream.write(
          `GET ${target.pathname}${target.search} HTTP/1.1\r\nHost: ${target.host}\r\nConnection: Upgrade\r\nOrigin: ${target.origin}\r\n${forwardedHeaders.join('\r\n')}\r\n\r\n`,
        )
        if (head.length > 0) upstream.write(head)
        upstream.pipe(socket)
        socket.pipe(upstream)
      })
      const cleanup = (): void => {
        release?.()
        upstream.destroy()
        socket.destroy()
      }
      upstream.on('error', cleanup)
      socket.on('error', cleanup)
      socket.on('close', () => {
        release?.()
        upstream.destroy()
      })
    })().catch(() => socket.destroy())
  })

  return {
    /** Whether this phone currently has the PWA open in the foreground. */
    isDeviceActive(input: { id: string }): { active: boolean } {
      const seenAt = activeDevices.get(input.id)
      if (seenAt === undefined) return { active: false }
      if (currentTime() - seenAt > PHONE_PRESENCE_TTL_MS) {
        activeDevices.delete(input.id)
        return { active: false }
      }
      return { active: true }
    },
    /** The bound port; differs from `props.port` only when that is 0. */
    port(): number {
      const address = server.address()
      return typeof address === 'object' && address ? address.port : props.port
    },
    listen(): Promise<void> {
      return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(props.port, '127.0.0.1', () => {
          server.off('error', reject)
          resolve()
        })
      })
    },
    close(): Promise<void> {
      return new Promise((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      })
    },
  }
}

export type PhoneGateway = ReturnType<typeof createPhoneGateway>
