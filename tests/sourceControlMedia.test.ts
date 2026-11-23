import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { createServer } from 'vite'

import { agentCenterApiPlugin } from '../src/server/agentCenterApi'
import { createTempRepository } from './helpers/fixtures'

const exec = promisify(execFile)

test('serves changed media from the working tree and HEAD', async () => {
  const fixture = await createTempRepository()
  try {
    await exec('git', ['init'], { cwd: fixture.root })
    await exec('git', ['config', 'user.email', 'test@example.com'], { cwd: fixture.root })
    await exec('git', ['config', 'user.name', 'Test user'], { cwd: fixture.root })
    await exec('git', ['add', '-A'], { cwd: fixture.root })
    await exec('git', ['commit', '-m', 'initialize'], { cwd: fixture.root })
    const original = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0a, 0x1a, 0x0a, 0x00])
    const changed = Buffer.from([...original, 0x01])
    await writeFile(join(fixture.root, 'image.png'), original)
    await exec('git', ['add', 'image.png'], { cwd: fixture.root })
    await exec('git', ['commit', '-m', 'add image'], { cwd: fixture.root })
    await writeFile(join(fixture.root, 'image.png'), changed)
    await writeFile(join(fixture.root, 'untracked.png'), changed)
    const server = await createServer({
      configFile: false,
      root: fixture.root,
      plugins: [agentCenterApiPlugin({ root: fixture.root })],
      server: { host: '127.0.0.1', port: 0 },
    })
    try {
      await server.listen()
      const address = server.httpServer!.address()
      assert.ok(address && typeof address !== 'string')
      const base = `http://127.0.0.1:${address.port}/api/source-control/media`
      const mediaUrl = (path: string, side: 'working' | 'head'): string =>
        `${base}?path=${encodeURIComponent(path)}&side=${side}`
      const working = await fetch(mediaUrl('image.png', 'working'))
      assert.equal(working.status, 200)
      assert.equal(working.headers.get('content-type'), 'image/png')
      assert.match(working.headers.get('cache-control') ?? '', /no-store/)
      assert.deepEqual(Buffer.from(await working.arrayBuffer()), changed)
      const head = await fetch(mediaUrl('image.png', 'head'))
      assert.equal(head.status, 200)
      assert.equal(head.headers.get('content-type'), 'image/png')
      assert.deepEqual(Buffer.from(await head.arrayBuffer()), original)
      const addedHead = await fetch(mediaUrl('untracked.png', 'head'))
      assert.equal(addedHead.status, 400)
      const outside = await fetch(mediaUrl('../image.png', 'working'))
      assert.equal(outside.status, 400)
    } finally {
      await server.close()
    }
  } finally {
    await fixture.cleanup()
  }
})
