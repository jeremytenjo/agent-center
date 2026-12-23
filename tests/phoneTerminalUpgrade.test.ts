import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, request, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createPhoneGateway } from '../desktop/phoneGateway/createPhoneGateway/createPhoneGateway'
import { createPhoneDevices } from '../src/modules/phoneAccess/server/phoneDevices/phoneDevices'
import { createPhonePairing } from '../src/modules/phoneAccess/server/phonePairing/phonePairing'
import { phoneProjectId } from '../src/modules/phoneAccess/server/phoneProjectId/phoneProjectId'

test('the gateway forwards a terminal upgrade the project server accepts', async () => {
  const root = mkdtempSync(join(tmpdir(), 'ac-phone-terminal-'))
  const staticDirectory = join(root, 'phone')
  mkdirSync(staticDirectory)
  writeFileSync(join(staticDirectory, 'index.html'), '<!doctype html>')
  let upstreamHeaders: IncomingHttpHeaders | undefined
  let upstreamUrl = ''
  // Node emits `upgrade` only for a request carrying `Connection: Upgrade`.
  const project = createServer((_request, response) => {
    response.writeHead(426)
    response.end()
  })
  project.on('upgrade', (incoming, socket) => {
    upstreamHeaders = incoming.headers
    upstreamUrl = incoming.url ?? ''
    socket.end(
      'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
    )
  })
  await new Promise<void>((resolve) => project.listen(0, '127.0.0.1', resolve))
  const projectHost = `127.0.0.1:${(project.address() as AddressInfo).port}`
  const pairing = createPhonePairing()
  const directory = join(root, 'repo')
  const gateway = createPhoneGateway({
    port: 0,
    staticDirectory,
    devices: createPhoneDevices({ file: join(root, 'devices.json') }),
    pairing,
    projects: () => [{ name: 'Repo', path: directory, available: true }],
    serverFor: async () => ({ url: `http://${projectHost}` }),
    pushPublicKey: () => 'public-key',
    reportError: () => undefined,
  })
  await gateway.listen()
  const base = `http://127.0.0.1:${gateway.port()}`
  try {
    const paired = await fetch(`${base}/gateway/pair`, {
      method: 'POST',
      headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: pairing.issue().code, name: 'iPhone' }),
    })
    const cookie = (paired.headers.get('set-cookie') ?? '').split(';')[0]!
    const path = `/p/${phoneProjectId({ directory }).id}/api/workspace/terminal?session=t1`
    const status = await new Promise<number>((resolve, reject) => {
      const outgoing = request(`${base}${path}`, {
        headers: {
          cookie,
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          Origin: 'https://phone.example.ts.net',
          'Sec-Fetch-Site': 'same-origin',
          'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
          'Sec-WebSocket-Version': '13',
        },
      })
      outgoing.on('upgrade', (response, socket) => {
        socket.destroy()
        resolve(response.statusCode ?? 0)
      })
      outgoing.on('response', (response) => resolve(response.statusCode ?? 0))
      outgoing.on('error', reject)
      outgoing.end()
    })
    assert.equal(status, 101)
    assert.equal(upstreamUrl, '/api/workspace/terminal?session=t1')
    assert.equal(upstreamHeaders?.host, projectHost)
    // The terminal accepts only a loopback origin that matches its host.
    assert.equal(upstreamHeaders?.origin, `http://${projectHost}`)
    assert.equal(upstreamHeaders?.cookie, undefined)
  } finally {
    await gateway.close()
    await new Promise<void>((resolve) => {
      project.close(() => resolve())
      project.closeAllConnections()
    })
  }
})
