import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { prepareProjectSettings } from '../desktop/projects/projectSettings'
import {
  forgetProjectStorageState,
  projectDataDirectory,
} from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import {
  deleteAgentModel,
  importProviderModel,
  listAgentModelSettings,
  setProviderApiKey,
} from '../src/core/agents/agentModelSettings/agentModelSettings'

const settingsFile = (root: string): string =>
  join(root, '.agent-center', 'agent-models.json')

test('project settings are isolated and only migrate the project configuration', async () => {
  const base = await mkdtemp(join(tmpdir(), 'agent-center-project-settings-'))
  const userData = join(base, 'app')
  const first = join(base, 'first')
  const second = join(base, 'second')
  try {
    await mkdir(join(userData, '.agent-center'), { recursive: true })
    await mkdir(join(first, '.agent-center'), { recursive: true })
    await writeFile(join(userData, '.agent-center', 'agent-models.json'), 'shared')
    await writeFile(join(first, '.agent-center', 'agent-models.json'), 'project')
    const firstRoot = (await prepareProjectSettings({ userData, directory: first })).root
    const secondRoot = (await prepareProjectSettings({ userData, directory: second }))
      .root
    const firstFile = settingsFile(firstRoot)
    const secondFile = settingsFile(secondRoot)
    assert.notEqual(firstRoot, secondRoot)
    assert.equal(await readFile(firstFile, 'utf8'), 'project')
    await assert.rejects(readFile(secondFile, 'utf8'), /ENOENT/)
    assert.equal((await stat(firstFile)).mode & 0o777, 0o600)
    await writeFile(firstFile, 'updated')
    await writeFile(
      join(userData, '.agent-center', 'agent-models.json'),
      'changed shared',
    )
    await prepareProjectSettings({ userData, directory: first })
    await prepareProjectSettings({ userData, directory: second })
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
  // Settings from before project ids lived in a folder named by the path's hash.
  const hashed = join(
    userData,
    'project-settings',
    createHash('sha256').update(directory).digest('hex'),
  )
  try {
    await mkdir(join(userData, '.agent-center'), { recursive: true })
    await mkdir(join(hashed, '.agent-center'), { recursive: true })
    await writeFile(join(userData, '.agent-center', 'agent-models.json'), 'shared')
    await writeFile(settingsFile(hashed), 'shared')
    const { root } = await prepareProjectSettings({ userData, directory })
    assert.equal(await readFile(settingsFile(root), 'utf8'), 'shared')

    await writeFile(settingsFile(root), 'project specific')
    await prepareProjectSettings({ userData, directory })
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
      process.env.AGENT_CENTER_SETTINGS_ROOT = (
        await prepareProjectSettings({ userData, directory: root })
      ).root
      await importProviderModel({
        root,
        providerName: 'DeepSeek',
        modelId: 'deepseek-flash',
        label: 'DeepSeek Flash',
      })
      await setProviderApiKey({ root, providerName: 'DeepSeek', apiKey: 'project-key' })
    }
    process.env.AGENT_CENTER_SETTINGS_ROOT = (
      await prepareProjectSettings({ userData, directory: first })
    ).root
    await deleteAgentModel({ root: first, id: 'deepseek-flash' })
    assert.equal(
      (await listAgentModelSettings({ root: first })).models.some(
        (model) => model.id === 'deepseek-flash',
      ),
      false,
    )

    process.env.AGENT_CENTER_SETTINGS_ROOT = (
      await prepareProjectSettings({ userData, directory: second })
    ).root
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

test('a registered project gets an id and its local data moves into app data by that id', async () => {
  const base = await mkdtemp(join(tmpdir(), 'agent-center-project-data-'))
  const userData = join(base, 'app')
  const directory = join(base, 'project')
  try {
    await mkdir(join(directory, '.agent-center', 'conversations'), { recursive: true })
    await mkdir(join(directory, '.agent-center', 'preview-old'), { recursive: true })
    await writeFile(join(directory, '.agent-center', 'conversations', 'c1.json'), '{}')
    await writeFile(join(directory, '.agent-center', 'setup-assistant.json'), '{}')
    await writeFile(join(directory, '.agent-center', 'agent-types.json'), '{}')
    await mkdir(userData, { recursive: true })
    await writeFile(
      join(userData, 'projects.json'),
      JSON.stringify({ projects: [{ path: directory, name: 'Project' }] }),
    )
    const { root } = await prepareProjectSettings({ userData, directory })
    const { projects } = JSON.parse(
      await readFile(join(userData, 'projects.json'), 'utf8'),
    )
    const id = projects[0].id as string
    assert.match(id, /^[0-9a-f-]{36}$/)
    const data = join(userData, 'projects', id)
    assert.equal(root, join(data, 'settings'))
    // Machine-local data moves; obsolete files go; settings that convert to
    // tracked files wait in the project for the project server to convert them.
    assert.equal(await readFile(join(data, 'conversations', 'c1.json'), 'utf8'), '{}')
    // Preview's old staging stays until Preview deletes it.
    assert.deepEqual((await readdir(join(directory, '.agent-center'))).sort(), [
      'agent-types.json',
      'preview-old',
    ])
    const marker = JSON.parse(await readFile(join(data, 'storage.json'), 'utf8'))
    assert.equal(marker.root, directory)
    assert.equal(
      projectDataDirectory({ root: directory, userDataDirectory: userData }),
      data,
    )

    // The id survives the next start.
    await prepareProjectSettings({ userData, directory })
    const again = JSON.parse(await readFile(join(userData, 'projects.json'), 'utf8'))
    assert.equal(again.projects[0].id, id)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('a build that does not move data keeps using the project folder until the move', async () => {
  const base = await mkdtemp(join(tmpdir(), 'agent-center-project-data-'))
  const userData = join(base, 'app')
  const directory = join(base, 'project')
  try {
    await mkdir(join(directory, '.agent-center', 'conversations'), { recursive: true })
    await writeFile(join(directory, '.agent-center', 'conversations', 'c1.json'), '{}')
    await mkdir(userData, { recursive: true })
    await writeFile(
      join(userData, 'projects.json'),
      JSON.stringify({ projects: [{ path: directory, name: 'Project' }] }),
    )
    await prepareProjectSettings({ userData, directory, moveData: false })
    forgetProjectStorageState()
    assert.equal(
      projectDataDirectory({ root: directory, userDataDirectory: userData }),
      join(directory, '.agent-center'),
    )
    assert.equal(
      await readFile(
        join(directory, '.agent-center', 'conversations', 'c1.json'),
        'utf8',
      ),
      '{}',
    )

    await prepareProjectSettings({ userData, directory })
    const { projects } = JSON.parse(
      await readFile(join(userData, 'projects.json'), 'utf8'),
    )
    assert.equal(
      projectDataDirectory({ root: directory, userDataDirectory: userData }),
      join(userData, 'projects', projects[0].id),
    )
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
