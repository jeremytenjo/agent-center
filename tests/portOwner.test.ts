import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test from 'node:test'

import {
  findFreePort,
  isPortListening,
  localPortOf,
  readMainPreviewUrl,
  readPortOwnership,
  writeMainPreviewPort,
} from '../src/core/repositories/portOwner/portOwner'

const listen = (): Promise<{ server: Server; port: number }> =>
  new Promise((done) => {
    const server = createServer()
    server.listen({ port: 0, host: '127.0.0.1' }, () => {
      const address = server.address()
      done({ server, port: typeof address === 'object' && address ? address.port : 0 })
    })
  })

const close = (server: Server): Promise<void> =>
  new Promise((done) => server.close(() => done()))

test('only local http addresses have a port to check', () => {
  assert.equal(localPortOf({ url: 'http://127.0.0.1:3000/' }).port, 3000)
  assert.equal(localPortOf({ url: 'http://localhost:5173/app' }).port, 5173)
  assert.equal(localPortOf({ url: 'http://localhost/' }).port, 80)
  assert.equal(localPortOf({ url: 'https://example.com:3000/' }).port, null)
  assert.equal(localPortOf({ url: 'about:blank' }).port, null)
})

test(
  'a port served from another repository is reported with its owner',
  {
    skip: process.platform === 'win32',
  },
  async () => {
    const other = await mkdtemp(join(tmpdir(), 'agent-center-port-owner-'))
    const { server, port } = await listen()
    try {
      execFileSync('git', ['init', '-q'], { cwd: other })
      const repository = execFileSync('git', ['rev-parse', '--show-toplevel'], {
        encoding: 'utf8',
      }).trim()

      // This test process listens from this repository.
      const own = await readPortOwnership({ root: process.cwd(), port })
      assert.equal(own.listening, true)
      assert.equal(own.owner?.pid, process.pid)
      assert.equal(own.sameProject, true)

      const foreign = await readPortOwnership({ root: other, port })
      assert.equal(foreign.listening, true)
      assert.equal(foreign.sameProject, false)
      assert.equal(foreign.owner?.name, basename(repository))

      const free = await findFreePort({ from: port - 1, span: 5 })
      assert.ok(free.port && free.port !== port)
    } finally {
      await close(server)
      await rm(other, { recursive: true, force: true })
    }
  },
)

test('nothing listening reports no owner', async () => {
  const { server, port } = await listen()
  assert.equal((await isPortListening({ port })).listening, true)
  await close(server)
  assert.equal((await isPortListening({ port })).listening, false)
  const result = await readPortOwnership({ root: process.cwd(), port })
  assert.equal(result.listening, false)
  assert.equal(result.owner, null)
  assert.equal(result.sameProject, false)
})

test('a moved main preview keeps its host and changes only the port', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-main-preview-'))
  const previous = process.env.AGENT_CENTER_SETTINGS_ROOT
  delete process.env.AGENT_CENTER_SETTINGS_ROOT
  try {
    const fallback = 'http://127.0.0.1:3000'
    assert.equal((await readMainPreviewUrl({ root, fallback })).url, fallback)
    assert.equal(
      (await writeMainPreviewPort({ root, port: 3001, fallback })).url,
      'http://127.0.0.1:3001',
    )
    assert.equal(
      (await readMainPreviewUrl({ root, fallback })).url,
      'http://127.0.0.1:3001',
    )
    assert.equal(
      (await writeMainPreviewPort({ root, port: 3000, fallback })).url,
      fallback,
    )
    assert.equal((await readMainPreviewUrl({ root, fallback })).url, fallback)
  } finally {
    if (previous === undefined) delete process.env.AGENT_CENTER_SETTINGS_ROOT
    else process.env.AGENT_CENTER_SETTINGS_ROOT = previous
    await rm(root, { recursive: true, force: true })
  }
})
