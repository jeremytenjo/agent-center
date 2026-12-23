import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'

import {
  isPersonalPhoneApiRequestAllowed,
  isPhoneApiRequestAllowed,
} from '../../../src/modules/phoneAccess/core/phoneApiAccess/phoneApiAccess'

import { phoneProjectId } from '../../../src/modules/phoneAccess/server/phoneProjectId/phoneProjectId'

import { servePhoneStatic } from '../servePhoneStatic/servePhoneStatic'
import {
  acceptedEncoding,
  compressibleAnswer,
  createEncoder,
} from '../compression/compression'
import {
  type Project,
  sendJson,
  readJsonBody,
  sendError,
  readCookie,
  isSameOrigin,
  droppedRequestHeaders,
  securityHeaders,
  PHONE_COOKIE,
  scopedApiPath,
  macOnlyMessage,
  MAC_ONLY,
} from './gatewayHttp/gatewayHttp'
import type { PhoneGatewayProps } from './phoneGatewayTypes/phoneGatewayTypes'
import { handleDeviceRoute } from './phoneDeviceRoutes/phoneDeviceRoutes'
import { attachUpgradeProxy } from './upgradeProxy/upgradeProxy'

/** How long a foreground presence heartbeat keeps pushes quiet for that phone. */
export const PHONE_PRESENCE_TTL_MS = 25_000

export function createPhoneGateway(props: PhoneGatewayProps) {
  let failedPairings = 0
  const activeDevices = new Map<string, number>()
  const currentTime = (): number => (props.now ? props.now() : Date.now())

  const projectById = (id: string): Project | undefined =>
    props
      .projects()
      .find((project) => phoneProjectId({ directory: project.path }).id === id)

  const proxy = createProxy(props)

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

    if (
      device &&
      (await handleDeviceRoute(
        { props, activeDevices, currentTime, projectById },
        request,
        response,
        url,
        method,
        device,
      ))
    )
      return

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

  const server = createGatewayServer({ handle, reportError: props.reportError })
  attachUpgradeProxy(server, props, projectById)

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

function createProxy(props: PhoneGatewayProps) {
  return async (input: {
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
}

function createGatewayServer({
  handle,
  reportError,
}: {
  handle: (request: IncomingMessage, response: ServerResponse) => Promise<true | void>
  reportError: PhoneGatewayProps['reportError']
}) {
  return createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      reportError(error)
      if (!response.headersSent)
        sendError(
          response,
          503,
          error instanceof Error ? error.message : 'The phone gateway failed.',
        )
      else response.destroy()
    })
  })
}
