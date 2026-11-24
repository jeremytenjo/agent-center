import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { prepareProjectSettings } from '../desktop/projects/projectSettings'
import {
  deleteAgentModel,
  importProviderModel,
  listAgentModelSettings,
  setProviderApiKey,
} from '../src/core/agents/agentModelSettings/agentModelSettings'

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

test('preserves project settings even when they match the app-wide file', async () => {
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
    assert.equal(await readFile(settingsFile(root), 'utf8'), 'shared')

    await writeFile(settingsFile(root), 'project specific')
    prepareProjectSettings({ userData, directory })
    assert.equal(await readFile(settingsFile(root), 'utf8'), 'project specific')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('deleting a model in one desktop project preserves the other project and its key', async () => {
  const base = await mkdtemp(join(tmpdir(), 'agent-center-project-delete-'))
  const previous = process.env.AGENT_CENTER_SETTINGS_ROOT
  const first = join(base, 'first')
  const second = join(base, 'second')
  const userData = join(base, 'app')
  try {
    for (const root of [first, second]) {
      process.env.AGENT_CENTER_SETTINGS_ROOT = prepareProjectSettings({
        userData,
        directory: root,
      }).root
      await importProviderModel({
        root,
        providerName: 'DeepSeek',
        modelId: 'deepseek-flash',
        label: 'DeepSeek Flash',
      })
      await setProviderApiKey({ root, providerName: 'DeepSeek', apiKey: 'project-key' })
    }
    process.env.AGENT_CENTER_SETTINGS_ROOT = prepareProjectSettings({
      userData,
      directory: first,
    }).root
    await deleteAgentModel({ root: first, id: 'deepseek-flash' })
    assert.equal(
      (await listAgentModelSettings({ root: first })).models.some(
        (model) => model.id === 'deepseek-flash',
      ),
      false,
    )

    process.env.AGENT_CENTER_SETTINGS_ROOT = prepareProjectSettings({
      userData,
      directory: second,
    }).root
    const model = (await listAgentModelSettings({ root: second })).models.find(
      (candidate) => candidate.id === 'deepseek-flash',
    )
    assert.equal(model?.hasApiKey, true)
    const stored = await readFile(
      settingsFile(process.env.AGENT_CENTER_SETTINGS_ROOT),
      'utf8',
    )
    assert.match(stored, /project-key/)
  } finally {
    if (previous === undefined) delete process.env.AGENT_CENTER_SETTINGS_ROOT
    else process.env.AGENT_CENTER_SETTINGS_ROOT = previous
    await rm(base, { recursive: true, force: true })
  }
})
