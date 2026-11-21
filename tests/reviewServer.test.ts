import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import test from 'node:test'

import { createReviewServer } from '../src/server/reviewPages/reviewServer/reviewServer'

function childFixture() {
  const child = new EventEmitter() as ChildProcess
  let killed = false
  child.kill = () => {
    killed = true
    return true
  }
  return { child, wasKilled: () => killed }
}

test('reuses a ready server without starting another process', async () => {
  let starts = 0
  const server = createReviewServer({
    root: '/tmp',
    probe: async () => 'ready',
    start: () => {
      starts++
      return childFixture().child
    },
  })
  assert.deepEqual(await server.ensureReady(), {
    origin: 'http://localhost:8081',
    started: false,
  })
  assert.equal(starts, 0)
})

test('concurrent requests share one startup and wait for readiness', async () => {
  let starts = 0
  let probes = 0
  const child = childFixture()
  const server = createReviewServer({
    root: '/tmp',
    probe: async () => (++probes < 3 ? 'absent' : 'ready'),
    start: () => {
      starts++
      return child.child
    },
  })
  const results = await Promise.all([
    server.ensureReady(),
    server.ensureReady(),
    server.ensureReady(),
  ])
  assert.equal(starts, 1)
  assert.ok(results.every((result) => result.started))
  assert.equal(child.wasKilled(), false)
})

test('waits for an existing starting server without spawning a duplicate', async () => {
  let starts = 0
  let probes = 0
  const server = createReviewServer({
    root: '/tmp',
    probe: async () => (++probes < 3 ? 'starting' : 'ready'),
    start: () => {
      starts++
      return childFixture().child
    },
  })
  assert.equal((await server.ensureReady()).started, false)
  assert.equal(starts, 0)
})

test('rejects an occupied port and never stops its existing process', async () => {
  let starts = 0
  const server = createReviewServer({
    root: '/tmp',
    probe: async () => 'conflict',
    start: () => {
      starts++
      return childFixture().child
    },
  })
  await assert.rejects(server.ensureReady(), /occupied/)
  assert.equal(starts, 0)
})

test('reports startup errors and timeouts and allows retry', async () => {
  const child = childFixture()
  let starts = 0
  const server = createReviewServer({
    root: '/tmp',
    timeoutMs: 20,
    probe: async () => 'absent',
    start: () => {
      starts++
      return child.child
    },
  })
  await assert.rejects(server.ensureReady(), /did not become ready/)
  assert.equal(child.wasKilled(), true)
  await assert.rejects(server.ensureReady(), /did not become ready/)
  assert.equal(starts, 2)
  const failed = createReviewServer({
    root: '/tmp',
    probe: async () => 'absent',
    start: () => {
      const fixture = childFixture()
      queueMicrotask(() => fixture.child.emit('error', new Error('secret')))
      return fixture.child
    },
  })
  await assert.rejects(failed.ensureReady(), /Could not start/)
})

test('rejects remote and credential-bearing app origins', () => {
  assert.throws(
    () => createReviewServer({ root: '/tmp', origin: 'https://example.com' }),
    /local HTTP origin/,
  )
  assert.throws(
    () => createReviewServer({ root: '/tmp', origin: 'http://user:pass@localhost:8081' }),
    /local HTTP origin/,
  )
})

test('a real listening server is reused only when it belongs to the configured repository', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { spawn } = await import('node:child_process')
  const { once } = await import('node:events')
  const root = await mkdtemp(join(tmpdir(), 'review-server-'))
  const child = spawn(
    process.execPath,
    [
      '-e',
      "const http=require('http');const s=http.createServer((req,res)=>res.end('packager-status:running'));s.listen(0,'127.0.0.1',()=>console.log(s.address().port))",
    ],
    { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] },
  )
  try {
    const [data] = (await once(child.stdout!, 'data')) as [Buffer]
    const origin = `http://127.0.0.1:${data.toString().trim()}`
    const match = createReviewServer({ root, origin })
    assert.equal((await match.ensureReady()).started, false)
    const other = createReviewServer({ root: '/', origin })
    await assert.rejects(other.ensureReady(), /occupied/)
  } finally {
    child.kill()
    await once(child, 'exit').catch(() => undefined)
    await rm(root, { recursive: true, force: true })
  }
})

test('starts a missing local server and waits for its real readiness endpoint', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { spawn } = await import('node:child_process')
  const { createServer } = await import('node:net')
  const { once } = await import('node:events')
  const root = await mkdtemp(join(tmpdir(), 'review-start-'))
  const reserve = createServer()
  await new Promise<void>((resolve) => reserve.listen(0, '127.0.0.1', resolve))
  const address = reserve.address()
  assert.ok(address && typeof address !== 'string')
  const port = address.port
  await new Promise<void>((resolve, reject) =>
    reserve.close((error) => (error ? reject(error) : resolve())),
  )
  let child: ChildProcess | undefined
  const server = createReviewServer({
    root,
    origin: `http://127.0.0.1:${port}`,
    timeoutMs: 5000,
    start: () => {
      child = spawn(
        process.execPath,
        [
          '-e',
          `setTimeout(()=>require('http').createServer((req,res)=>res.end('packager-status:running')).listen(${port},'127.0.0.1'),300)`,
        ],
        { cwd: root, stdio: 'ignore' },
      )
      return child
    },
  })
  try {
    assert.equal((await server.ensureReady()).started, true)
    assert.equal((await server.ensureReady()).started, false)
  } finally {
    if (child) {
      const exited = once(child, 'exit')
      child.kill()
      await exited
    }
    await rm(root, { recursive: true, force: true })
  }
})
