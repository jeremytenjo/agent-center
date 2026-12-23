import type { Server } from 'node:http'
import type { PhoneGatewayProps } from '../phoneGatewayTypes/phoneGatewayTypes'
import {
  type Project,
  readCookie,
  isSameOrigin,
  droppedRequestHeaders,
} from '../gatewayHttp/gatewayHttp'
import { isPhoneApiRequestAllowed } from '../../../../src/modules/phoneAccess/core/phoneApiAccess/phoneApiAccess'
import { connect as netConnect } from 'node:net'

/** Proxies a paired phone's WebSocket upgrades to the project server it names. */
export function attachUpgradeProxy(
  server: Server,
  props: PhoneGatewayProps,
  projectById: (id: string) => Project | undefined,
): void {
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
}
