import { strict as assert } from 'node:assert'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'
import { createAgentPreviews } from '../src/server/agents/agentPreviews/agentPreviews'

test('agent previews share a server per agent and stop independently', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-preview-'))
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ scripts: { dev: 'node server.cjs' } }),
  )
  await writeFile(
    join(root, 'server.cjs'),
    `const http = require('node:http'); const port = Number(process.argv[process.argv.indexOf('--port') + 1]); http.createServer((req, res) => res.end('ok')).listen(port, '127.0.0.1');`,
  )
  const previews = createAgentPreviews()
  try {
    const [first, same] = await Promise.all([
      previews.start({ key: 'first', root }),
      previews.start({ key: 'first', root }),
    ])
    const second = await previews.start({ key: 'second', root })
    assert.equal(first.port, same.port)
    assert.notEqual(first.port, second.port)
    let status = await previews.status({ key: 'first' })
    for (let attempt = 0; attempt < 30 && status.state === 'starting'; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      status = await previews.status({ key: 'first' })
    }
    assert.equal(status.state, 'running')
    await previews.pause({ key: 'first' })
    assert.equal((await previews.status({ key: 'first' })).state, 'stopped')
    assert.equal(
      (await previews.list()).previews.find((item) => item.key === 'first')?.port,
      first.port,
    )
    await assert.rejects(
      new Promise<void>((resolve, reject) => {
        const contender = createServer()
        contender.once('error', reject)
        contender.listen(first.port, '127.0.0.1', () => contender.close(() => resolve()))
      }),
      /EADDRINUSE/,
    )
    await previews.resume({ key: 'first' })
    assert.equal(
      (await previews.list()).previews.find((item) => item.key === 'first')?.port,
      first.port,
    )
    status = await previews.status({ key: 'first' })
    for (let attempt = 0; attempt < 30 && status.state === 'starting'; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      status = await previews.status({ key: 'first' })
    }
    assert.equal(status.state, 'running')
    previews.stop({ key: 'first' })
    assert.equal((await previews.status({ key: 'first' })).state, 'missing')
    assert.notEqual((await previews.status({ key: 'second' })).state, 'missing')
  } finally {
    previews.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('loads the canonical project environment for a worktree preview', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'agent-preview-config-'))
  const root = await mkdtemp(join(tmpdir(), 'agent-preview-tree-'))
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ scripts: { dev: 'node server.cjs' } }),
  )
  await writeFile(
    join(root, 'server.cjs'),
    `const http = require('node:http'); const port = Number(process.argv[process.argv.indexOf('--port') + 1]); http.createServer((req, res) => res.end(process.env.PREVIEW_VALUE + ':' + process.env.PREVIEW_OVERRIDE)).listen(port, '127.0.0.1');`,
  )
  await writeFile(
    join(projectRoot, '.env.local'),
    'PREVIEW_VALUE=from-file\nPREVIEW_OVERRIDE=file\n',
  )
  await writeFile(
    join(root, 'agent-center.config.ts'),
    `export default {\n  preview: {\n    envFile: '.env.local',\n    env: { PREVIEW_OVERRIDE: 'configured' },\n  },\n}\n`,
  )
  const previews = createAgentPreviews()
  try {
    const started = await previews.start({ key: 'agent', root, projectRoot })
    let status = await previews.status({ key: 'agent' })
    for (let attempt = 0; attempt < 30 && status.state === 'starting'; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      status = await previews.status({ key: 'agent' })
    }
    assert.equal(status.state, 'running')
    assert.equal(
      await (await fetch(`http://127.0.0.1:${started.port}`)).text(),
      'from-file:configured',
    )
  } finally {
    previews.close()
    await rm(root, { recursive: true, force: true })
    await rm(projectRoot, { recursive: true, force: true })
  }
})

test('rejects environment files outside the canonical project', async () => {
  const projectRoot = await mkdtemp(join(tmpdir(), 'agent-preview-escape-'))
  const root = await mkdtemp(join(tmpdir(), 'agent-preview-worktree-'))
  const outside = join(dirname(projectRoot), `${basename(projectRoot)}-outside.env`)
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ scripts: { dev: 'node server.cjs' } }),
  )
  await writeFile(outside, 'SECRET=value')
  await writeFile(
    join(root, 'agent-center.config.ts'),
    `export default { preview: { envFile: ${JSON.stringify(`../${basename(outside)}`)} } }\n`,
  )
  const previews = createAgentPreviews()
  try {
    await assert.rejects(
      () => previews.start({ key: 'agent', root, projectRoot }),
      /inside the project/,
    )
  } finally {
    previews.close()
    await rm(root, { recursive: true, force: true })
    await rm(projectRoot, { recursive: true, force: true })
    await rm(outside, { force: true })
  }
})

test('runs npmScript without extra arguments and provides the allocated port', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-preview-npm-script-'))
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ scripts: { dev: 'node server.cjs' } }),
  )
  await writeFile(
    join(root, 'agent-center.config.ts'),
    `export default { preview: { npmScript: 'dev' } }`,
  )
  await writeFile(
    join(root, 'server.cjs'),
    `const http = require('node:http'); http.createServer((req, res) => res.end(JSON.stringify(process.argv.slice(2)))).listen(Number(process.env.PORT), '127.0.0.1');`,
  )
  const previews = createAgentPreviews()
  try {
    const started = await previews.start({ key: 'npm-script', root })
    let status = await previews.status({ key: 'npm-script' })
    for (let attempt = 0; attempt < 30 && status.state === 'starting'; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      status = await previews.status({ key: 'npm-script' })
    }
    assert.equal(status.state, 'running')
    assert.deepEqual(await (await fetch(`http://127.0.0.1:${started.port}`)).json(), [])
  } finally {
    previews.close()
    await rm(root, { recursive: true, force: true })
  }
})
