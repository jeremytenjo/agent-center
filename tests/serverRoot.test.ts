import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { resolveServerRoot } from '../src/server/resolveServerRoot/resolveServerRoot'

async function createDirectory(): Promise<string> {
  return realpath(await mkdtemp(join(tmpdir(), 'server-root-')))
}

test('nested integration serves the host repository', async () => {
  const root = await createDirectory()
  try {
    const integrationDirectory = join(root, 'integrations', 'agent-center')
    await mkdir(join(root, 'features'))
    await mkdir(integrationDirectory, { recursive: true })
    const resolved = await resolveServerRoot({ integrationDirectory })
    assert.equal(resolved.root, root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('standalone integration serves its own repository', async () => {
  const root = await createDirectory()
  try {
    await mkdir(join(root, 'features'))
    const resolved = await resolveServerRoot({ integrationDirectory: root })
    assert.equal(resolved.root, root)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('configured root is used even before the project has features', async () => {
  const root = await createDirectory()
  const project = await createDirectory()
  try {
    await mkdir(join(root, 'features'))
    const resolved = await resolveServerRoot({
      integrationDirectory: root,
      configured: project,
    })
    assert.equal(resolved.root, project)
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(project, { recursive: true, force: true })
  }
})

test('falls back to the integration directory outside a host repository', async () => {
  const integrationDirectory = await createDirectory()
  try {
    const resolved = await resolveServerRoot({ integrationDirectory })
    assert.equal(resolved.root, integrationDirectory)
  } finally {
    await rm(integrationDirectory, { recursive: true, force: true })
  }
})
