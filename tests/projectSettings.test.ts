import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { prepareProjectSettings } from '../desktop/projects/projectSettings'

test('project settings are isolated and migrate existing configuration only once', async () => {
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
    const firstFile = join(firstRoot, '.feature-manager', 'agent-models.json')
    const secondFile = join(secondRoot, '.feature-manager', 'agent-models.json')
    assert.notEqual(firstRoot, secondRoot)
    assert.equal(await readFile(firstFile, 'utf8'), 'project')
    assert.equal(await readFile(secondFile, 'utf8'), 'shared')
    assert.equal((await stat(firstFile)).mode & 0o777, 0o600)
    await writeFile(firstFile, 'updated')
    await writeFile(
      join(userData, '.feature-manager', 'agent-models.json'),
      'changed shared',
    )
    prepareProjectSettings({ userData, directory: first })
    prepareProjectSettings({ userData, directory: second })
    assert.equal(await readFile(firstFile, 'utf8'), 'updated')
    assert.equal(await readFile(secondFile, 'utf8'), 'shared')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
