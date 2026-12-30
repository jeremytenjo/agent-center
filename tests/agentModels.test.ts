import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import { flushActivityQueue } from '../src/core/activity/activityQueue/activityQueue'
import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { listActivityEvents } from '../src/core/activity/activityStorage/activityStorage'
import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { readFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import {
  defaultAgentModelSettings,
  findAgentModel,
  resolveAgentModel,
} from '../src/modules/providers/core/agentModels/agentModels'
import {
  applyDefaultModelEverywhere,
  clearAgentTypeDefault,
  createAgentModel,
  deleteAgentModel,
  deleteAgentProvider,
  importProviderModel,
  listAgentModelSettings,
  resolveDshHome,
  setAgentModelDefaultEffort,
  setAgentTypeDefault,
  setCommitMessageEffort,
  setCommitMessageModel,
  setGuideEffort,
  setGuideModel,
  setDefaultAgentEffort,
  setDefaultAgentModel,
  setPlanningEffort,
  setPlanningModel,
  setProviderApiKey,
  setProviderDefaultAgentModel,
  syncAgentModelEfforts,
  summarizeAgentModel,
  updateAgentModel,
  updateProviderConnection,
} from '../src/core/agents/agentModelSettings/agentModelSettings'
import { createAgentRunner } from '../src/server/agents/agentRunner/agentRunner'

import { createTempRepository } from './helpers/fixtures'

const fakeDsh = `#!/usr/bin/env node
const fs = require('node:fs')
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => { input += chunk })
process.stdin.on('end', () => {
  if (process.env.FAKE_DSH_ARGS) fs.writeFileSync(process.env.FAKE_DSH_ARGS, JSON.stringify(process.argv.slice(2)))
  if (process.env.FAKE_DSH_INPUT) fs.writeFileSync(process.env.FAKE_DSH_INPUT, input)
  if (process.env.FAKE_DSH_ENV) fs.writeFileSync(process.env.FAKE_DSH_ENV, process.env.FAKE_DSH_KEY ?? '')
  console.log(JSON.stringify({ type: 'session', sessionId: 'session-test' }))
  console.log(JSON.stringify({ type: 'status', phase: 'turn_start', turn: 1 }))
  console.log(JSON.stringify({ type: 'status', phase: 'step_start', turn: 1, step: 1 }))
  setTimeout(() => console.log(JSON.stringify({ type: 'final', sessionId: 'session-test', reason: { kind: 'completed' }, text: 'DeepSeek says hi' })), 20)
})
`

const waitFor = async (props: { check: () => Promise<boolean> }): Promise<void> => {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    if (await props.check()) return
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error('Timed out waiting for the DeepSeek conversation.')
}

test('saving a provider API key configures that provider for the project', async () => {
  const fixture = await createTempRepository()
  try {
    const before = await listAgentModelSettings({ root: fixture.root })
    assert.deepEqual(before.configuredProviders, [])
    const after = await setProviderApiKey({
      root: fixture.root,
      providerName: 'DeepSeek',
      apiKey: 'sk-test',
    })
    assert.ok(after.configuredProviders.includes('DeepSeek'))
    assert.ok(after.models.some((model) => model.providerName === 'DeepSeek'))
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('stores a model and effort default per agent type, and clamps them', async () => {
  const fixture = await createTempRepository()
  try {
    await importProviderModel({
      root: fixture.root,
      providerName: 'DeepSeek',
      modelId: 'deepseek-flash',
      label: 'DeepSeek-V4.1 Flash',
    })
    const stored = await setAgentTypeDefault({
      root: fixture.root,
      typeId: 'task',
      modelId: 'deepseek-flash',
      effort: 'high',
    })
    assert.deepEqual(stored.typeDefaults.task, {
      modelId: 'deepseek-flash',
      effort: 'high',
    })

    // Unsupported effort falls back to the model default instead of persisting.
    const clamped = await setAgentTypeDefault({
      root: fixture.root,
      typeId: 'task',
      effort: 'extreme',
    })
    const taskModel = clamped.models.find(
      (model) => model.id === clamped.typeDefaults.task.modelId,
    )
    assert.equal(taskModel?.efforts?.includes(clamped.typeDefaults.task.effort), true)

    const reloaded = await listAgentModelSettings({ root: fixture.root })
    assert.deepEqual(reloaded.typeDefaults.task, clamped.typeDefaults.task)

    await assert.rejects(
      () =>
        setAgentTypeDefault({
          root: fixture.root,
          typeId: 'task',
          modelId: 'missing-model',
        }),
      /enabled model/i,
    )

    const cleared = await clearAgentTypeDefault({ root: fixture.root, typeId: 'task' })
    assert.equal(cleared.typeDefaults.task, undefined)
  } finally {
    await fixture.cleanup()
  }
})

test('a dsh home falls back into the repository when the configured home is read-only', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-dsh-home-'))
  const previous = process.env.DSH_HOME
  try {
    // A file where a directory is needed makes the write probe fail.
    const blocker = join(root, 'blocker')
    await writeFile(blocker, 'not a directory')
    process.env.DSH_HOME = join(blocker, 'home')
    assert.equal(
      resolveDshHome({ root }),
      join(projectDataDirectory({ root: root }), 'dsh-home'),
    )

    const writable = join(root, 'writable-home')
    process.env.DSH_HOME = writable
    assert.equal(resolveDshHome({ root }), writable)
    assert.equal(
      await stat(writable)
        .then((info) => info.isDirectory())
        .catch(() => false),
      true,
    )
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    await rm(root, { recursive: true, force: true })
  }
})

test('resolves the configured agent models and falls back to the default', () => {
  const models = defaultAgentModelSettings.models.map((model) =>
    summarizeAgentModel({ model }),
  )
  const resolve = (id?: string) =>
    resolveAgentModel({
      models,
      defaultModelId: defaultAgentModelSettings.defaultModelId,
      id,
    })
  const luna = resolve('gpt-5.6-luna')
  assert.ok(luna)
  assert.equal(luna.runtime, 'codex')
  const flash = resolve('deepseek-flash')
  assert.ok(flash)
  assert.equal(flash.runtime, 'dsh')
  const fallback = resolve('unknown-model')
  assert.ok(fallback)
  assert.equal(fallback.id, defaultAgentModelSettings.defaultModelId)
  assert.equal(findAgentModel({ models, id: 'unknown-model' }), undefined)
})

test('stores model settings locally, keeps saved keys, and never returns them', async () => {
  const fixture = await createTempRepository()
  try {
    const created = await createAgentModel({
      root: fixture.root,
      input: {
        label: 'DeepSeek Test',
        provider: 'deepseek',
        providerName: 'DeepSeek',
        model: 'deepseek-flash',
        runtime: 'dsh',
        auth: { type: 'api-key', envKey: 'DEEPSEEK_TEST_KEY' },
        apiKey: 'sk-test',
        enabled: true,
      },
    })
    const model = created.models.find((candidate) => candidate.label === 'DeepSeek Test')
    assert.ok(model)
    assert.equal(model.hasApiKey, true)
    assert.equal('apiKey' in model, false)
    const file = JSON.parse(
      await readFile(join(fixture.root, '.agent-center', 'agent-models.json'), 'utf8'),
    ) as { models: { id: string; apiKey: string | null }[] }
    assert.equal(
      file.models.find((candidate) => candidate.id === model.id)?.apiKey,
      'sk-test',
    )
    assert.equal(
      (await stat(join(fixture.root, '.agent-center', 'agent-models.json'))).mode & 0o777,
      0o600,
    )
    const updated = await updateAgentModel({
      root: fixture.root,
      id: model.id,
      input: {
        label: 'DeepSeek Test',
        provider: 'deepseek',
        providerName: 'DeepSeek',
        model: 'deepseek-flash',
        runtime: 'dsh',
        auth: { type: 'api-key', envKey: 'DEEPSEEK_TEST_KEY' },
        enabled: true,
      },
    })
    assert.equal(
      updated.models.find((candidate) => candidate.id === model.id)?.hasApiKey,
      true,
    )
    const cleared = await updateAgentModel({
      root: fixture.root,
      id: model.id,
      input: {
        label: 'DeepSeek Test',
        provider: 'deepseek',
        providerName: 'DeepSeek',
        model: 'deepseek-flash',
        runtime: 'dsh',
        auth: { type: 'api-key', envKey: 'DEEPSEEK_TEST_KEY' },
        clearApiKey: true,
        enabled: true,
      },
    })
    assert.equal(
      cleared.models.find((candidate) => candidate.id === model.id)?.hasApiKey,
      false,
    )
    const defaults = await setDefaultAgentModel({ root: fixture.root, id: model.id })
    assert.equal(defaults.defaultModelId, model.id)
    const deleted = await deleteAgentModel({ root: fixture.root, id: model.id })
    assert.equal(
      deleted.models.some((candidate) => candidate.id === model.id),
      false,
    )
    const listed = await listAgentModelSettings({ root: fixture.root })
    assert.equal(listed.models.length, 1)
  } finally {
    await fixture.cleanup()
  }
})

test('removes a provider and reassigns defaults to a remaining provider', async () => {
  const fixture = await createTempRepository()
  try {
    await setProviderDefaultAgentModel({
      root: fixture.root,
      id: 'gpt-6.1-terra',
    })
    await setProviderDefaultAgentModel({
      root: fixture.root,
      id: 'deepseek-flash',
    })
    const before = await listAgentModelSettings({ root: fixture.root })
    assert.ok(before.models.some((model) => model.providerName === 'OpenAI'))
    const after = await deleteAgentProvider({
      root: fixture.root,
      providerName: 'OpenAI',
    })
    assert.equal(
      after.models.some((model) => model.providerName === 'OpenAI'),
      false,
    )
    assert.ok(after.models.some((model) => model.providerName === 'DeepSeek'))
    assert.equal(after.configuredProviders.includes('OpenAI'), false)
    assert.equal('OpenAI' in after.providerDefaults, false)
    assert.ok(after.models.some((model) => model.id === after.defaultModelId))
    // Without the desktop global accounts, the last provider leaves none configured.
    const empty = await deleteAgentProvider({
      root: fixture.root,
      providerName: 'DeepSeek',
    })
    assert.deepEqual(empty.configuredProviders, [])
    assert.deepEqual(empty.models, [])
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('reconnects a removed provider from its built-in model template', async () => {
  const fixture = await createTempRepository()
  try {
    await setProviderDefaultAgentModel({ root: fixture.root, id: 'gpt-6.1-terra' })
    await setProviderDefaultAgentModel({ root: fixture.root, id: 'deepseek-flash' })
    await deleteAgentProvider({ root: fixture.root, providerName: 'OpenAI' })
    const reconnected = await importProviderModel({
      root: fixture.root,
      providerName: 'OpenAI',
      modelId: 'gpt-6.1-terra',
      label: 'GPT-6.1 Terra',
      makeDefault: true,
    })
    const model = reconnected.models.find((candidate) => candidate.id === 'gpt-6.1-terra')
    assert.equal(model?.providerName, 'OpenAI')
    assert.equal(model?.runtime, 'codex')
    assert.equal(reconnected.providerDefaults.OpenAI, 'gpt-6.1-terra')
    assert.ok(reconnected.configuredProviders.includes('OpenAI'))
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('reconnects a removed API-key provider from its built-in template', async () => {
  const fixture = await createTempRepository()
  try {
    await setProviderDefaultAgentModel({ root: fixture.root, id: 'gpt-6.1-terra' })
    await setProviderDefaultAgentModel({ root: fixture.root, id: 'deepseek-flash' })
    await deleteAgentProvider({ root: fixture.root, providerName: 'DeepSeek' })
    const reconnected = await setProviderApiKey({
      root: fixture.root,
      providerName: 'DeepSeek',
      apiKey: 'sk-deepseek-reconnected',
    })
    const flash = reconnected.models.find(
      (candidate) => candidate.id === 'deepseek-flash',
    )
    assert.ok(flash)
    assert.equal(flash.providerName, 'DeepSeek')
    assert.equal(flash.hasApiKey, true)
    assert.equal(reconnected.providerDefaults.DeepSeek, 'deepseek-flash')
    assert.ok(reconnected.configuredProviders.includes('DeepSeek'))
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('saves a provider API key for all of its API-key models without exposing it', async () => {
  const fixture = await createTempRepository()
  try {
    await importProviderModel({
      root: fixture.root,
      providerName: 'DeepSeek',
      modelId: 'deepseek-flash',
      label: 'DeepSeek-V4.1 Flash',
    })
    const saved = await setProviderApiKey({
      root: fixture.root,
      providerName: 'DeepSeek',
      apiKey: 'sk-deepseek-test',
    })
    const flash = saved.models.find((model) => model.id === 'deepseek-flash')
    assert.ok(flash)
    assert.equal(flash.hasApiKey, true)
    assert.equal(JSON.stringify(saved).includes('sk-deepseek-test'), false)
    const raw = await readFile(
      join(fixture.root, '.agent-center/agent-models.json'),
      'utf8',
    )
    assert.match(raw, /sk-deepseek-test/)
  } finally {
    await fixture.cleanup()
  }
})

test('updates provider connection across its models without changing model identities', async () => {
  const fixture = await createTempRepository()
  try {
    await createAgentModel({
      root: fixture.root,
      input: {
        id: 'deepseek-second',
        label: 'Second',
        provider: 'deepseek',
        providerName: 'DeepSeek',
        model: 'second-model',
        runtime: 'dsh',
        auth: { type: 'api-key', envKey: 'DEEPSEEK_API_KEY' },
        apiKey: 'old-key',
        enabled: true,
      },
    })
    const updated = await updateProviderConnection({
      root: fixture.root,
      providerName: 'DeepSeek',
      runtime: 'dsh',
      auth: { type: 'api-key', envKey: 'NEW_KEY' },
      command: '/path/to/dsh',
      apiKey: 'new-key',
    })
    const models = updated.models.filter((model) => model.providerName === 'DeepSeek')
    assert.equal(models.length, 2)
    assert.deepEqual(
      models.map((model) => model.model),
      ['deepseek-flash', 'second-model'],
    )
    assert.ok(
      models.every(
        (model) =>
          model.auth.type === 'api-key' &&
          model.auth.envKey === 'NEW_KEY' &&
          model.command === '/path/to/dsh',
      ),
    )
    assert.doesNotMatch(JSON.stringify(updated), /new-key/)
    const stored = JSON.parse(
      await readFile(join(fixture.root, '.agent-center/agent-models.json'), 'utf8'),
    ) as { models: { providerName: string; apiKey: string | null }[] }
    assert.ok(
      stored.models
        .filter((model) => model.providerName === 'DeepSeek')
        .every((model) => model.apiKey === 'new-key'),
    )
    await updateProviderConnection({
      root: fixture.root,
      providerName: 'DeepSeek',
      runtime: 'dsh',
      auth: { type: 'api-key', envKey: 'NEW_KEY' },
      command: null,
      clearApiKey: true,
    })
    const cleared = JSON.parse(
      await readFile(join(fixture.root, '.agent-center/agent-models.json'), 'utf8'),
    ) as { models: { providerName: string; apiKey: string | null }[] }
    assert.ok(
      cleared.models
        .filter((model) => model.providerName === 'DeepSeek')
        .every((model) => model.apiKey === null),
    )
  } finally {
    await fixture.cleanup()
  }
})

test('sets a model default effort', async () => {
  const fixture = await createTempRepository()
  try {
    await importProviderModel({
      root: fixture.root,
      providerName: 'OpenAI',
      modelId: 'gpt-6.1-terra',
      label: 'GPT-6.1 Terra',
    })
    const view = await setAgentModelDefaultEffort({
      root: fixture.root,
      id: 'gpt-6.1-terra',
      effort: 'high',
    })
    assert.equal(
      view.models.find((model) => model.id === 'gpt-6.1-terra')?.defaultEffort,
      'high',
    )
    const listed = await listAgentModelSettings({ root: fixture.root })
    assert.equal(
      listed.models.find((model) => model.id === 'gpt-6.1-terra')?.defaultEffort,
      'high',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('sets the commit message effort', async () => {
  const fixture = await createTempRepository()
  try {
    const view = await setCommitMessageEffort({ root: fixture.root, effort: 'high' })
    assert.equal(view.commitMessageEffort, 'high')
    const listed = await listAgentModelSettings({ root: fixture.root })
    assert.equal(listed.commitMessageEffort, 'high')
  } finally {
    await fixture.cleanup()
  }
})

test('Ask Agent Center defaults to Haiku at medium and takes any enabled model', async () => {
  const fixture = await createTempRepository()
  try {
    const listed = await listAgentModelSettings({ root: fixture.root })
    assert.equal(listed.guideModelId, 'claude-haiku-5-5')
    assert.equal(listed.guideEffort, 'medium')
    assert.equal(
      (await setGuideModel({ root: fixture.root, id: 'gpt-6.1-terra' })).guideModelId,
      'gpt-6.1-terra',
    )
    await assert.rejects(
      setGuideModel({ root: fixture.root, id: 'removed-model' }),
      /enabled model/,
    )
    const view = await setGuideModel({ root: fixture.root, id: 'claude-sonnet-5-5' })
    assert.equal(view.guideModelId, 'claude-sonnet-5-5')
    assert.equal(
      (await setGuideEffort({ root: fixture.root, effort: 'high' })).guideEffort,
      'high',
    )
    await assert.rejects(
      setGuideEffort({ root: fixture.root, effort: 'ludicrous' }),
      /supports/,
    )
    const saved = await listAgentModelSettings({ root: fixture.root })
    assert.equal(saved.guideModelId, 'claude-sonnet-5-5')
    assert.equal(saved.guideEffort, 'high')
  } finally {
    await fixture.cleanup()
  }
})

test('sets the commit message model', async () => {
  const fixture = await createTempRepository()
  try {
    await importProviderModel({
      root: fixture.root,
      providerName: 'OpenAI',
      modelId: 'gpt-5.6-luna',
      label: 'GPT-5.6 Luna',
    })
    const view = await setCommitMessageModel({ root: fixture.root, id: 'gpt-5.6-luna' })
    assert.equal(view.commitMessageModelId, 'gpt-5.6-luna')
    const listed = await listAgentModelSettings({ root: fixture.root })
    assert.equal(listed.commitMessageModelId, 'gpt-5.6-luna')
  } finally {
    await fixture.cleanup()
  }
})

test('syncs provider effort levels onto configured models', async () => {
  const fixture = await createTempRepository()
  try {
    await importProviderModel({
      root: fixture.root,
      providerName: 'OpenAI',
      modelId: 'gpt-6.1-terra',
      label: 'GPT-6.1 Terra',
    })
    const view = await syncAgentModelEfforts({
      root: fixture.root,
      models: [
        { id: 'gpt-6.1-terra', efforts: ['low', 'high', 'xhigh'], defaultEffort: 'high' },
      ],
    })
    const model = view.models.find((candidate) => candidate.id === 'gpt-6.1-terra')
    assert.deepEqual(model?.efforts, ['low', 'high', 'xhigh'])
    assert.equal(model?.defaultEffort, 'high')
  } finally {
    await fixture.cleanup()
  }
})

test('sets a global default effort', async () => {
  const fixture = await createTempRepository()
  try {
    const view = await setDefaultAgentEffort({ root: fixture.root, effort: 'high' })
    assert.equal(view.defaultEffort, 'high')
    const listed = await listAgentModelSettings({ root: fixture.root })
    assert.equal(listed.defaultEffort, 'high')
  } finally {
    await fixture.cleanup()
  }
})

test('sets a default model for each provider and repairs it when a model is hidden', async () => {
  const fixture = await createTempRepository()
  try {
    await importProviderModel({
      root: fixture.root,
      providerName: 'OpenAI',
      modelId: 'gpt-6.1-terra',
      label: 'GPT-6.1 Terra',
    })
    const initial = await listAgentModelSettings({ root: fixture.root })
    assert.equal(initial.providerDefaults.OpenAI, 'gpt-6.1-terra')
    assert.equal(initial.providerDefaults.DeepSeek, undefined)
    const changed = await setProviderDefaultAgentModel({
      root: fixture.root,
      id: 'gpt-5.6-luna',
    })
    assert.equal(changed.providerDefaults.OpenAI, 'gpt-5.6-luna')
    const luna = changed.models.find((model) => model.id === 'gpt-5.6-luna')
    assert.ok(luna)
    const hidden = await updateAgentModel({
      root: fixture.root,
      id: 'gpt-5.6-luna',
      input: {
        label: luna.label,
        description: luna.description,
        provider: luna.provider,
        providerName: luna.providerName,
        model: luna.model,
        runtime: luna.runtime,
        auth: luna.auth,
        command: luna.command,
        enabled: false,
      },
    })
    assert.equal(
      hidden.models.find((model) => model.id === 'gpt-5.6-luna')?.enabled,
      false,
    )
    assert.equal(hidden.providerDefaults.OpenAI, 'gpt-6.1-terra')
    assert.equal(hidden.providerDefaults.DeepSeek, undefined)
    const file = JSON.parse(
      await readFile(join(fixture.root, '.agent-center', 'agent-models.json'), 'utf8'),
    ) as { providerDefaults: Record<string, string> }
    assert.deepEqual(file.providerDefaults, { OpenAI: 'gpt-6.1-terra' })
    const restored = await setProviderDefaultAgentModel({
      root: fixture.root,
      id: 'gpt-5.6-luna',
    })
    assert.equal(restored.providerDefaults.OpenAI, 'gpt-5.6-luna')
    assert.equal(
      restored.models.find((model) => model.id === 'gpt-5.6-luna')?.enabled,
      true,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('lists only providers the project has configured', async () => {
  const fixture = await createTempRepository()
  try {
    const initial = await listAgentModelSettings({ root: fixture.root })
    assert.deepEqual(initial.configuredProviders, [])
    assert.deepEqual(initial.models, [])

    const added = await importProviderModel({
      root: fixture.root,
      providerName: 'OpenAI',
      modelId: 'gpt-6.1-terra',
      label: 'GPT-6.1 Terra',
    })
    assert.deepEqual(added.configuredProviders, ['OpenAI'])
    assert.equal(
      added.models.every((model) => model.provider === 'openai'),
      true,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('tolerates settings written with future fields', async () => {
  const fixture = await createTempRepository()
  try {
    await mkdir(join(fixture.root, '.agent-center'), { recursive: true })
    await writeFile(
      join(fixture.root, '.agent-center', 'agent-models.json'),
      JSON.stringify({ ...defaultAgentModelSettings, futureProviderField: true }),
    )
    const view = await listAgentModelSettings({ root: fixture.root })
    assert.deepEqual(view.configuredProviders, [])
  } finally {
    await fixture.cleanup()
  }
})

test('leaves providers in legacy settings unconfigured until they are added', async () => {
  const fixture = await createTempRepository()
  try {
    const legacy = { ...defaultAgentModelSettings } as Record<string, unknown>
    delete legacy.configuredProviders
    await mkdir(join(fixture.root, '.agent-center'), { recursive: true })
    await writeFile(
      join(fixture.root, '.agent-center', 'agent-models.json'),
      JSON.stringify(legacy),
    )
    const view = await listAgentModelSettings({ root: fixture.root })
    assert.deepEqual(view.configuredProviders, [])
    assert.deepEqual(view.models, [])
  } finally {
    await fixture.cleanup()
  }
})

test('imports an offered provider model using the provider configuration', async () => {
  const fixture = await createTempRepository()
  try {
    const added = await importProviderModel({
      root: fixture.root,
      providerName: 'OpenAI',
      modelId: 'gpt-6.1-sol',
      label: 'GPT-6.1-Sol',
      description: 'Latest workhorse model.',
    })
    const model = added.models.find((candidate) => candidate.model === 'gpt-6.1-sol')
    assert.ok(model)
    assert.equal(model.providerName, 'OpenAI')
    assert.equal(model.runtime, 'codex')
    assert.equal(model.auth.type, 'cli')
    assert.equal(model.enabled, true)
    assert.equal(added.providerDefaults.OpenAI, 'gpt-6.1-terra')
    const defaulted = await importProviderModel({
      root: fixture.root,
      providerName: 'OpenAI',
      modelId: 'gpt-6-astra',
      label: 'GPT-6-Astra',
      makeDefault: true,
    })
    const astra = defaulted.models.find((candidate) => candidate.model === 'gpt-6-astra')
    assert.ok(astra)
    assert.equal(astra.enabled, true)
    assert.equal(defaulted.providerDefaults.OpenAI, astra.id)
  } finally {
    await fixture.cleanup()
  }
})

test('routes DeepSeek messages through the harness and persists the conversation', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-dsh')
  const argsFile = join(fixture.root, 'dsh-args.json')
  const inputFile = join(fixture.root, 'dsh-input.txt')
  await writeFile(executable, fakeDsh)
  await chmod(executable, 0o755)
  const previousKey = process.env.DEEPSEEK_API_KEY
  const previousArgs = process.env.FAKE_DSH_ARGS
  const previousInput = process.env.FAKE_DSH_INPUT
  process.env.FAKE_DSH_ARGS = argsFile
  process.env.FAKE_DSH_INPUT = inputFile
  delete process.env.DEEPSEEK_API_KEY
  const runner = createAgentRunner({ root: fixture.root, dshCommand: executable })
  try {
    await assert.rejects(
      runner.sendFeature({
        featureId: fixture.featureId,
        message: 'Hi',
        model: 'deepseek-flash',
      }),
      /needs an API key\. Add one in Agent Center model settings/,
    )
    process.env.DEEPSEEK_API_KEY = 'test-key'
    await runner.sendFeature({
      featureId: fixture.featureId,
      message: 'Hi',
      attachments: [
        { name: 'notes.txt', data: Buffer.from('DeepSeek notes').toString('base64') },
      ],
      model: 'deepseek-flash',
    })
    await waitFor({
      check: async () => {
        const conversation = await runner.inspectFeature({ featureId: fixture.featureId })
        return (
          !conversation.busy &&
          Boolean(
            conversation.history?.turns?.some(
              (turn: { items: { type: string; text?: string }[] }) =>
                turn.items.some(
                  (item: { type: string; text?: string }) =>
                    item.type === 'agentMessage' && item.text === 'DeepSeek says hi',
                ),
            ),
          )
        )
      },
    })
    const conversation = await runner.inspectFeature({ featureId: fixture.featureId })
    assert.equal(conversation.model, 'deepseek-flash')
    const state = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    assert.equal(state.state.featureAgentModel, 'deepseek-flash')
    assert.equal(state.state.featureAgentDshSessionId, 'session-test')
    assert.equal(state.state.featureAgentMessages?.length, 2)
    assert.equal(state.state.featureAgentMessages?.[1].role, 'agent')
    const attachmentPath = (await readFile(inputFile, 'utf8'))
      .split('Attached file notes.txt: ')[1]
      ?.trim()
    assert.ok(attachmentPath)
    assert.equal(await readFile(attachmentPath, 'utf8'), 'DeepSeek notes')
    await runner.sendFeature({
      featureId: fixture.featureId,
      message: 'Continue',
      model: 'deepseek-flash',
    })
    await waitFor({
      check: async () => {
        const next = await runner.inspectFeature({ featureId: fixture.featureId })
        return (
          !next.busy &&
          (next.history?.turns
            ?.flatMap((turn: { items: { type: string; text?: string }[] }) => turn.items)
            .filter(
              (item: { type: string; text?: string }) => item.type === 'agentMessage',
            ).length ?? 0) >= 2
        )
      },
    })
    const args = JSON.parse(await readFile(argsFile, 'utf8')) as string[]
    assert.ok(args.includes('--session-id'))
    assert.ok(args.includes('session-test'))
    await flushActivityQueue({ root: fixture.root }).flushed
    const { project } = await resolveActivityProject({ root: fixture.root })
    const { events } = listActivityEvents({ project, featureId: fixture.featureId })
    const replies = events.filter((event) => event.type === 'agent_response')
    const users = events.filter((event) => event.type === 'user_message')
    assert.equal(replies.length, 2)
    assert.equal(users.length, 2)
    assert.equal(
      events.filter((event) => event.type === 'conversation_resumed').length,
      1,
    )
    assert.ok(
      replies.every(
        (event) => event.harness === 'dsh' && event.nativeSessionId === 'session-test',
      ),
    )
    assert.deepEqual(
      new Set(replies.map((event) => event.sessionId)),
      new Set(users.map((event) => event.sessionId)),
    )
  } finally {
    runner.close()
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = previousKey
    if (previousArgs === undefined) delete process.env.FAKE_DSH_ARGS
    else process.env.FAKE_DSH_ARGS = previousArgs
    if (previousInput === undefined) delete process.env.FAKE_DSH_INPUT
    else process.env.FAKE_DSH_INPUT = previousInput
    await fixture.cleanup()
  }
})

test('reports a DeepSeek turn that finishes without a response', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-empty-dsh')
  await writeFile(
    executable,
    `#!/usr/bin/env node
process.stdin.resume()
process.stdin.on('end', () => console.log(JSON.stringify({ type: 'final', reason: { kind: 'completed' }, text: '' })))
`,
  )
  await chmod(executable, 0o755)
  const previousKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'test-key'
  const runner = createAgentRunner({ root: fixture.root, dshCommand: executable })
  try {
    await runner.sendFeature({
      featureId: fixture.featureId,
      message: 'Approve',
      model: 'deepseek-flash',
    })
    await waitFor({
      check: async () => {
        const conversation = await runner.inspectFeature({ featureId: fixture.featureId })
        return Boolean(
          conversation.history?.turns?.some(
            (turn: { items: { type: string; text?: string }[] }) =>
              turn.items.some(
                (item) =>
                  item.type === 'errorMessage' &&
                  item.text?.includes('finished without a response'),
              ),
          ),
        )
      },
    })
  } finally {
    runner.close()
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = previousKey
    await fixture.cleanup()
  }
})

test('retries a closed DeepSeek session with the conversation transcript', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-closed-dsh')
  const inputFile = join(fixture.root, 'retry-input.txt')
  await writeFile(
    executable,
    `#!/usr/bin/env node
const fs = require('node:fs')
let input = ''
process.stdin.on('data', chunk => input += chunk)
process.stdin.on('end', () => {
  if (process.argv.includes('--session-id')) {
    process.stderr.write('dsh: session: flush on a closed handle')
    process.exitCode = 1
  } else {
    fs.writeFileSync(${JSON.stringify(inputFile)}, input)
    console.log(JSON.stringify({ type: 'session', sessionId: 'fresh-session' }))
    console.log(JSON.stringify({ type: 'final', reason: { kind: 'completed' }, text: 'Recovered' }))
  }
})`,
  )
  await chmod(executable, 0o755)
  const previousKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'test-key'
  const runner = createAgentRunner({ root: fixture.root, dshCommand: executable })
  try {
    await runner.sendFeature({
      featureId: fixture.featureId,
      message: 'First',
      model: 'deepseek-flash',
    })
    await waitFor({
      check: async () =>
        (
          await readFeatureState({
            featureId: fixture.featureId,
            stateFile: fixture.stateFile,
          })
        ).state.featureAgentMessages?.some((message) => message.text === 'Recovered') ??
        false,
    })
    await runner.sendFeature({
      featureId: fixture.featureId,
      message: 'Continue',
      model: 'deepseek-flash',
    })
    await waitFor({
      check: async () =>
        (
          await readFeatureState({
            featureId: fixture.featureId,
            stateFile: fixture.stateFile,
          })
        ).state.featureAgentMessages?.filter((message) => message.text === 'Recovered')
          .length === 2,
    })
    const input = await readFile(inputFile, 'utf8')
    assert.match(input, /First/)
    assert.match(input, /Continue/)
    const state = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    assert.equal(
      state.state.featureAgentMessages?.filter((message) => message.text === 'Continue')
        .length,
      1,
    )
    assert.equal(state.state.featureAgentDshSessionId, 'fresh-session')
  } finally {
    runner.close()
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = previousKey
    await fixture.cleanup()
  }
})

test('passes a saved API key from model settings to the harness', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-dsh-keyed')
  const envFile = join(fixture.root, 'dsh-key.txt')
  await writeFile(executable, fakeDsh)
  await chmod(executable, 0o755)
  const previousEnvFile = process.env.FAKE_DSH_ENV
  process.env.FAKE_DSH_ENV = envFile
  const runner = createAgentRunner({ root: fixture.root, dshCommand: executable })
  try {
    await createAgentModel({
      root: fixture.root,
      input: {
        id: 'keyed-dsh',
        label: 'Keyed DSH',
        provider: 'deepseek',
        providerName: 'DeepSeek',
        model: 'deepseek-flash',
        runtime: 'dsh',
        auth: { type: 'api-key', envKey: 'FAKE_DSH_KEY' },
        apiKey: 'sk-from-config',
        enabled: true,
      },
    })
    await runner.sendFeature({
      featureId: fixture.featureId,
      message: 'Use the configured key',
      model: 'keyed-dsh',
    })
    await waitFor({
      check: async () => {
        const conversation = await runner.inspectFeature({ featureId: fixture.featureId })
        return (
          !conversation.busy &&
          Boolean(
            conversation.history?.turns?.some((turn: { items: { type: string }[] }) =>
              turn.items.some((item: { type: string }) => item.type === 'agentMessage'),
            ),
          )
        )
      },
    })
    assert.equal(await readFile(envFile, 'utf8'), 'sk-from-config')
  } finally {
    runner.close()
    if (previousEnvFile === undefined) delete process.env.FAKE_DSH_ENV
    else process.env.FAKE_DSH_ENV = previousEnvFile
    await fixture.cleanup()
  }
})

test('stores a create feature model and effort separately from the global default', async () => {
  const fixture = await createTempRepository()
  try {
    await importProviderModel({
      root: fixture.root,
      providerName: 'DeepSeek',
      modelId: 'deepseek-flash',
      label: 'DeepSeek-V4.1 Flash',
    })
    const initial = await listAgentModelSettings({ root: fixture.root })
    assert.equal(initial.planningModelId, initial.defaultModelId)
    assert.equal(initial.planningEffort, initial.defaultEffort)

    const model = await setPlanningModel({ root: fixture.root, id: 'deepseek-flash' })
    assert.equal(model.planningModelId, 'deepseek-flash')
    assert.equal(model.defaultModelId, 'deepseek-flash')

    const effort = await setPlanningEffort({ root: fixture.root, effort: 'high' })
    assert.equal(effort.planningEffort, 'high')
    assert.equal(effort.planningModelId, 'deepseek-flash')

    const listed = await listAgentModelSettings({ root: fixture.root })
    assert.equal(listed.planningModelId, 'deepseek-flash')
    assert.equal(listed.planningEffort, 'high')
    await assert.rejects(
      setPlanningEffort({ root: fixture.root, effort: 'ultra' }),
      /supports low, high, max effort/,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('applies the project default model and effort to every other default at once', async () => {
  const fixture = await createTempRepository()
  try {
    await setProviderDefaultAgentModel({ root: fixture.root, id: 'gpt-6.1-terra' })
    await setProviderDefaultAgentModel({ root: fixture.root, id: 'deepseek-flash' })
    await setCommitMessageModel({ root: fixture.root, id: 'gpt-5.6-luna' })
    await setPlanningModel({ root: fixture.root, id: 'gpt-5.6-luna' })
    await setAgentTypeDefault({
      root: fixture.root,
      typeId: 'task',
      modelId: 'gpt-5.6-luna',
      effort: 'low',
    })
    await setDefaultAgentModel({ root: fixture.root, id: 'gpt-6.1-terra' })
    await setDefaultAgentEffort({ root: fixture.root, effort: 'high' })

    const view = await applyDefaultModelEverywhere({
      root: fixture.root,
      typeIds: ['task', 'setup-assistant'],
    })
    assert.equal(view.planningModelId, 'gpt-6.1-terra')
    assert.equal(view.planningEffort, 'high')
    assert.equal(view.commitMessageModelId, 'gpt-6.1-terra')
    assert.equal(view.commitMessageEffort, 'high')
    assert.deepEqual(view.typeDefaults.task, { modelId: 'gpt-6.1-terra', effort: 'high' })
    assert.deepEqual(view.typeDefaults['setup-assistant'], {
      modelId: 'gpt-6.1-terra',
      effort: 'high',
    })
    // The saved file matches what was returned.
    assert.deepEqual(await listAgentModelSettings({ root: fixture.root }), view)
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})
