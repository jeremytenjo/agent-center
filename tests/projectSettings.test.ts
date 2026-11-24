import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { prepareProjectSettings } from '../desktop/projects/projectSettings'

const settingsFile = (root: string): string =>
  join(root, '.feature-manager', 'agent-models.json')

test('project settings are isolated and only migrate the project configuration', async () => {
  const base = await mkdtemp(join(tmpdir(), 'agent-center-project-settings-'))
  const userData = join(base, 'app')
  const first = join(base, 'first')
  const second = join(base, 'second')
  try {
    await mkdir(join(userData, '.feature-manager'), { recursive: true })
    await mkdir(join(first, '.feature-manager'), { recursive: true })
    await writeFile(join(userData, '.feature-manager', 'agent-models.json'), 'shared')
    await writeFile(join(first, '.feature-manager', 'agent-models.json'), 'project')
    const firstRoot = prepareProjectSettings({ userData, directory: first }).root
    const secondRoot = prepareProjectSettings({ userData, directory: second }).root
    const firstFile = settingsFile(firstRoot)
    const secondFile = settingsFile(secondRoot)
    assert.notEqual(firstRoot, secondRoot)
    assert.equal(await readFile(firstFile, 'utf8'), 'project')
    await assert.rejects(readFile(secondFile, 'utf8'), /ENOENT/)
    assert.equal((await stat(firstFile)).mode & 0o777, 0o600)
    await writeFile(firstFile, 'updated')
    await writeFile(
      join(userData, '.feature-manager', 'agent-models.json'),
      'changed shared',
    )
    prepareProjectSettings({ userData, directory: first })
    prepareProjectSettings({ userData, directory: second })
    assert.equal(await readFile(firstFile, 'utf8'), 'updated')
    await assert.rejects(readFile(secondFile, 'utf8'), /ENOENT/)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('removes settings inherited from the app-wide file', async () => {
  const base = await mkdtemp(join(tmpdir(), 'agent-center-project-settings-'))
  const userData = join(base, 'app')
  const directory = join(base, 'inherited')
  const root = join(
    userData,
    'project-settings',
    createHash('sha256').update(directory).digest('hex'),
  )
  try {
    await mkdir(join(userData, '.feature-manager'), { recursive: true })
    await mkdir(join(root, '.feature-manager'), { recursive: true })
    await writeFile(join(userData, '.feature-manager', 'agent-models.json'), 'shared')
    await writeFile(settingsFile(root), 'shared')
    prepareProjectSettings({ userData, directory })
    await assert.rejects(readFile(settingsFile(root), 'utf8'), /ENOENT/)

    await writeFile(settingsFile(root), 'project specific')
    prepareProjectSettings({ userData, directory })
    assert.equal(await readFile(settingsFile(root), 'utf8'), 'project specific')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
