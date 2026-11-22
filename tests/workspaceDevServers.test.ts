import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createDevServers } from '../src/server/workspaces/devServers'

const waitFor = async (props: {
  check: () => boolean | Promise<boolean>
  label: string
}): Promise<void> => {
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    if (await props.check()) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`Timed out waiting for ${props.label}.`)
}

const project = async (props: { dev: boolean }): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-dev-server-'))
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ scripts: props.dev ? { dev: 'node dev.js' } : { test: 'true' } }),
  )
  if (props.dev)
    await writeFile(
      join(root, 'dev.js'),
      [
        "const http = require('node:http')",
        'const port = Number(process.env.PORT)',
        "http.createServer((_, response) => response.end('ok')).listen(port, '127.0.0.1', () => {",
        '  console.log(`Local: http://localhost:${port}/`)',
        '})',
      ].join('\n'),
    )
  return root
}

test('a worktree dev server boots on its own port and stops on request', async () => {
  const root = await project({ dev: true })
  const devServers = createDevServers({ root, basePort: 39_100 })
  try {
    const started = await devServers.start({
      workspaceId: 'worktree-example',
      root,
      name: 'feature/example',
    })
    assert.equal(started.status, 'starting')
    assert.ok(started.port > 39_100)
    assert.equal(started.url, `http://127.0.0.1:${started.port}`)

    // Starting again while it runs returns the same server instead of a second process.
    const again = await devServers.start({
      workspaceId: 'worktree-example',
      root,
      name: 'feature/example',
    })
    assert.equal(again.port, started.port)

    await waitFor({
      check: () => devServers.get('worktree-example')?.status === 'running',
      label: 'the dev server to answer',
    })
    const running = devServers.get('worktree-example')
    assert.ok(running)
    assert.match(running.log, /Local: http:\/\/localhost:/)

    await devServers.stop('worktree-example')
    assert.equal(devServers.get('worktree-example')?.status, 'stopped')
  } finally {
    devServers.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('a script that rejects --port still boots on the allocated port', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-dev-server-'))
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ scripts: { dev: 'node dev.js' } }),
  )
  await writeFile(
    join(root, 'dev.js'),
    [
      "const http = require('node:http')",
      "if (process.argv.includes('--port')) { console.error('Unknown option: --port'); process.exit(1) }",
      'const port = Number(process.env.PORT)',
      "http.createServer((_, response) => response.end('ok')).listen(port, '127.0.0.1', () => {",
      '  console.log(`Local: http://localhost:${port}/`)',
      '})',
    ].join('\n'),
  )
  const devServers = createDevServers({ root, basePort: 39_300 })
  try {
    const started = await devServers.start({
      workspaceId: 'worktree-picky',
      root,
      name: 'feature/picky',
    })
    assert.equal(started.status, 'starting')
    await waitFor({
      check: () => devServers.get('worktree-picky')?.status === 'running',
      label: 'the retried dev server to answer',
    })
    const running = devServers.get('worktree-picky')
    assert.ok(running)
    assert.equal(running.port, started.port)
    assert.match(running.log, /Retrying without --port/)
  } finally {
    devServers.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('a workspace without a dev script reports why it cannot boot', async () => {
  const root = await project({ dev: false })
  const devServers = createDevServers({ root, basePort: 39_200 })
  try {
    const started = await devServers.start({
      workspaceId: 'worktree-empty',
      root,
      name: 'feature/empty',
    })
    assert.equal(started.status, 'error')
    assert.match(started.message ?? '', /no dev script/)
  } finally {
    devServers.close()
    await rm(root, { recursive: true, force: true })
  }
})
