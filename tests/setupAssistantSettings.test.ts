import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createServer } from 'vite'
import {
  readSetupAssistantSettings,
  writeSetupAssistantSettings,
} from '../src/core/repositories/setupAssistantSettings/setupAssistantSettings'
import { agentCenterApiPlugin } from '../src/server/agentCenterApi'
import { resolveSetupAssistantVisibility } from '../src/hooks/useSetupAssistantVisibility/useSetupAssistantVisibility'

test('assistant stays visible by default and honors a manual close', () => {
  assert.equal(resolveSetupAssistantVisibility({ settings: undefined }).visible, true)
  assert.equal(
    resolveSetupAssistantVisibility({ settings: { visible: null } }).visible,
    true,
  )
  assert.equal(
    resolveSetupAssistantVisibility({ settings: { visible: true } }).visible,
    true,
  )
  assert.equal(
    resolveSetupAssistantVisibility({ settings: { visible: false } }).visible,
    false,
  )
})

test('setup assistant visibility persists per project and defaults to automatic', async () => {
  const first = await mkdtemp(join(tmpdir(), 'setup-assistant-first-'))
  const second = await mkdtemp(join(tmpdir(), 'setup-assistant-second-'))
  try {
    assert.deepEqual(await readSetupAssistantSettings({ root: first }), { visible: null })
    await writeSetupAssistantSettings({ root: first, visible: true })
    assert.deepEqual(await readSetupAssistantSettings({ root: first }), { visible: true })
    assert.deepEqual(await readSetupAssistantSettings({ root: second }), {
      visible: null,
    })
    await writeSetupAssistantSettings({ root: second, visible: false })
    assert.deepEqual(await readSetupAssistantSettings({ root: first }), { visible: true })
    assert.deepEqual(await readSetupAssistantSettings({ root: second }), {
      visible: false,
    })
  } finally {
    await rm(first, { recursive: true, force: true })
    await rm(second, { recursive: true, force: true })
  }
})

test('rejects a project settings directory redirected outside the repository', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setup-assistant-root-'))
  const outside = await mkdtemp(join(tmpdir(), 'setup-assistant-outside-'))
  try {
    await symlink(outside, join(root, '.feature-manager'))
    await assert.rejects(
      () => writeSetupAssistantSettings({ root, visible: true }),
      /inside the project/,
    )
    await assert.rejects(() => readSetupAssistantSettings({ root }), /inside the project/)
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true })
  }
})

test('project visibility API validates and saves the setting', async () => {
  const root = await mkdtemp(join(tmpdir(), 'setup-assistant-api-'))
  await mkdir(join(root, '.feature-manager'))
  const server = await createServer({
    configFile: false,
    root,
    plugins: [agentCenterApiPlugin({ root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  try {
    await server.listen()
    const address = server.httpServer?.address()
    if (!address || typeof address === 'string') throw new Error('Missing server address')
    const url = `http://127.0.0.1:${address.port}/api/project/setup-assistant`
    assert.deepEqual(await (await fetch(url)).json(), { visible: null })
    const save = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visible: true }),
    })
    assert.equal(save.status, 200)
    assert.deepEqual(await (await fetch(url)).json(), { visible: true })
    const invalid = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visible: 'yes' }),
    })
    assert.equal(invalid.status, 400)
    assert.deepEqual(await (await fetch(url)).json(), { visible: true })
  } finally {
    await server.close()
    await rm(root, { recursive: true, force: true })
  }
})
