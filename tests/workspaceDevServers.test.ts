import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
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

// Dev servers run detached in their own process group, so a failed, timed-out or
// interrupted test would otherwise leave them running. Every project root is
// tracked until its cleanup runs, and its process groups are killed directly
// rather than through stop(), whose liveness check can fail under load.
const liveRoots = new Set<string>()

const devServerGroups = (root: string): number[] => {
  try {
    const records: unknown = JSON.parse(
      readFileSync(join(root, '.agent-center', 'dev-servers', 'registry.json'), 'utf8'),
    )
    return Array.isArray(records)
      ? records
          .map((record: { pid?: unknown }) => record?.pid)
          .filter((pid): pid is number => typeof pid === 'number' && pid > 1)
      : []
  } catch {
    return []
  }
}

const killGroups = (pids: number[]): void => {
  for (const pid of pids) {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      /* Already stopped. */
    }
  }
}

const killAllDevServerGroups = (): void =>
  liveRoots.forEach((root) => killGroups(devServerGroups(root)))
process.once('exit', killAllDevServerGroups)
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    killAllDevServerGroups()
    process.exit(1)
  })

const newRoot = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-dev-server-'))
  liveRoots.add(root)
  return root
}

const cleanUp = async (props: {
  root: string
  servers: Array<ReturnType<typeof createDevServers> | undefined>
}): Promise<void> => {
  // Read the groups before stop() prunes stopped servers from the registry.
  const groups = devServerGroups(props.root)
  for (const servers of props.servers) {
    if (!servers) continue
    await Promise.all(servers.views().map((server) => servers.stop(server.workspaceId)))
    servers.close()
  }
  killGroups(groups)
  liveRoots.delete(props.root)
  await rm(props.root, { recursive: true, force: true })
}

const project = async (props: { dev: boolean }): Promise<string> => {
  const root = await newRoot()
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
    await cleanUp({ root, servers: [devServers] })
  }
})

test('a script that rejects --port still boots on the allocated port', async () => {
  const root = await newRoot()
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
    await cleanUp({ root, servers: [devServers] })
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
    await cleanUp({ root, servers: [devServers] })
  }
})

test('a running server reconnects after the API server closes', async () => {
  const root = await project({ dev: true })
  const first = createDevServers({ root, basePort: 39_400 })
  let restored: ReturnType<typeof createDevServers> | undefined
  try {
    const started = await first.start({
      workspaceId: 'feature-one',
      root,
      name: 'Feature one',
    })
    await waitFor({
      check: () => first.get('feature-one')?.status === 'running',
      label: 'first server',
    })
    first.close()
    restored = createDevServers({ root, basePort: 39_400 })
    await waitFor({
      check: () => restored?.get('feature-one')?.status === 'running',
      label: 'restored server',
    })
    assert.equal(restored.get('feature-one')?.port, started.port)
    assert.equal((await fetch(started.url)).status, 200)
    assert.equal(
      (await restored.start({ workspaceId: 'feature-one', root, name: 'Feature one' }))
        .port,
      started.port,
    )
  } finally {
    await cleanUp({ root, servers: [restored, first] })
  }
})

test('concurrent workspaces receive distinct ports', async () => {
  const root = await project({ dev: true })
  const servers = createDevServers({ root, basePort: 39_500 })
  try {
    const [first, second] = await Promise.all([
      servers.start({ workspaceId: 'feature-one', root, name: 'One' }),
      servers.start({ workspaceId: 'feature-two', root, name: 'Two' }),
    ])
    assert.notEqual(first.port, second.port)
    await waitFor({
      check: () =>
        servers.get('feature-one')?.status === 'running' &&
        servers.get('feature-two')?.status === 'running',
      label: 'both servers',
    })
  } finally {
    await cleanUp({ root, servers: [servers] })
  }
})

test('a dev server survives termination of its API server process', async () => {
  const root = await project({ dev: true })
  const moduleUrl = new URL('../src/server/workspaces/devServers.ts', import.meta.url)
    .href
  const child = spawn(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '-e',
      `
    import { createDevServers } from ${JSON.stringify(moduleUrl)};
    const servers = createDevServers({ root: process.env.TEST_ROOT, basePort: 39600 });
    const server = await servers.start({ workspaceId: 'feature-one', root: process.env.TEST_ROOT, name: 'One' });
    console.log(JSON.stringify(server));
    setInterval(() => {}, 1000);
  `,
    ],
    {
      cwd: process.cwd(),
      env: { ...process.env, TEST_ROOT: root },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  let restored: ReturnType<typeof createDevServers> | undefined
  try {
    let output = ''
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString()
    })
    await waitFor({ check: () => output.includes('\n'), label: 'supervisor launch' })
    const started = JSON.parse(output.trim()) as { url: string; port: number }
    await waitFor({
      check: async () =>
        fetch(started.url)
          .then((response) => response.ok)
          .catch(() => false),
      label: 'server response',
    })
    child.kill('SIGKILL')
    await new Promise<void>((done) => child.once('exit', () => done()))
    restored = createDevServers({ root, basePort: 39_600 })
    await waitFor({
      check: () => restored?.get('feature-one')?.status === 'running',
      label: 'reattached server',
    })
    assert.equal(restored.get('feature-one')?.port, started.port)
  } finally {
    child.kill('SIGKILL')
    await cleanUp({ root, servers: [restored] })
  }
})
