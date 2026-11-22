import { strict as assert } from 'node:assert'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createServer } from 'vite'

import { agentCenterApiPlugin } from '../src/server/agentCenterApi'
import { createTempRepository } from './helpers/fixtures'

test('the inspector endpoint opens project files and streams the request', async () => {
  const fixture = await createTempRepository()
  const server = await createServer({
    configFile: false,
    root: fixture.root,
    plugins: [agentCenterApiPlugin({ root: fixture.root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  const outside = await mkdtemp(join(tmpdir(), 'agent-center-outside-'))
  try {
    await writeFile(join(fixture.root, 'inspected.ts'), 'export const value = 1\n')
    await writeFile(join(outside, 'secret.ts'), 'export const secret = 1\n')
    await server.listen()
    const address = server.httpServer!.address()
    assert.ok(address && typeof address !== 'string')
    const base = `http://127.0.0.1:${address.port}`
    const response = await fetch(`${base}/api/inspector/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        file: join(fixture.root, 'inspected.ts'),
        line: 1,
        column: 1,
      }),
    })
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {
      path: 'inspected.ts',
      line: 1,
      column: 1,
    })
    const rejected = await fetch(`${base}/api/inspector/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file: join(outside, 'secret.ts') }),
    })
    assert.equal(rejected.status, 403)

    const controller = new AbortController()
    const events = await fetch(`${base}/api/events`, {
      signal: controller.signal,
    })
    const reader = events.body!.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    const readUntil = async (needle: string): Promise<string> => {
      const deadline = Date.now() + 3000
      while (Date.now() < deadline) {
        if (buffer.includes(needle)) return buffer
        const result = await reader.read()
        if (result.done) break
        buffer += decoder.decode(result.value, { stream: true })
      }
      throw new Error(`Did not receive ${needle}: ${buffer}`)
    }
    await readUntil('connected')
    await fetch(`${base}/api/inspector/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        file: join(fixture.root, 'inspected.ts'),
        line: 2,
        column: 3,
      }),
    })
    const message = await readUntil('open-file')
    assert.match(message, /inspected\.ts/)
    assert.match(message, /"line":2/)
    controller.abort()
  } finally {
    await server.close()
    await rm(outside, { recursive: true, force: true })
    await fixture.cleanup()
  }
})
