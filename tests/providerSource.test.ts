import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { aiProviderRequiredMessage } from '../src/modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import {
  agentModelRuntimeError,
  changeProviderSource,
  connectedModelChoice,
  createAgentModel,
  importProviderModel,
  reorderProviderModels,
  resolveAgentTypeModelDefault,
  listProjectDefaultOverrides,
  resetProjectDefaults,
  setAgentTypeDefault,
  setCommitMessageEffort,
  setPlanningEffort,
  deleteAgentProvider,
  readAgentModelSettings,
  resolveAgentModelConfig,
  listAgentModelSettings,
  setDefaultAgentModel,
  setProviderApiKey,
} from '../src/core/agents/agentModelSettings/agentModelSettings'
import {
  hasOwnProviderSettings,
  readProviderSource,
  resolveProviderRoot,
  writeProviderSource,
} from '../src/core/agents/providerSource/providerSource'
import {
  connectedModelFor,
  followDefaultModelId,
} from '../src/modules/providers/core/agentModels/agentModels'
import { createFeatureAgent } from '../src/core/agents/featureAgents/featureAgents'
import { readFeatureAgents } from '../src/core/agents/featureAgents/featureAgentStore/featureAgentStore'
import type { FeatureState } from '../src/schemas/state.schema'
import { generateSourceControlMessage } from '../src/core/sourceControl/generateCommitMessage'
import { createTempRepository } from './helpers/fixtures'

async function withDesktopSettings(
  run: (props: {
    global: string
    first: string
    second: string
    firstFeatureId: string
  }) => Promise<void>,
): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'agent-center-provider-source-'))
  const global = join(directory, 'global', 'Agent Center')
  await mkdir(global, { recursive: true })
  const first = await createTempRepository()
  const second = await createTempRepository()
  // Sharing needs a registered Git project.
  await mkdir(join(first.root, '.git'))
  await mkdir(join(second.root, '.git'))
  const previous = {
    global: process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT,
    projects: process.env.AGENT_CENTER_PROJECT_SETTINGS_DIR,
  }
  process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = global
  process.env.AGENT_CENTER_PROJECT_SETTINGS_DIR = join(directory, 'project-settings')
  try {
    await run({
      global,
      first: first.root,
      second: second.root,
      firstFeatureId: first.featureId,
    })
  } finally {
    if (previous.global === undefined)
      delete process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
    else process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = previous.global
    if (previous.projects === undefined)
      delete process.env.AGENT_CENTER_PROJECT_SETTINGS_DIR
    else process.env.AGENT_CENTER_PROJECT_SETTINGS_DIR = previous.projects
    await rm(directory, { recursive: true, force: true })
    await rm(first.root, { recursive: true, force: true })
    await rm(second.root, { recursive: true, force: true })
  }
}

test('projects without their own providers use the global accounts and keep their own defaults', async () => {
  await withDesktopSettings(async (props) => {
    assert.deepEqual(readProviderSource({ root: props.first }).source, { type: 'global' })
    assert.equal(resolveProviderRoot({ root: props.first }).providerRoot, props.global)

    await setProviderApiKey({
      root: props.first,
      providerName: 'DeepSeek',
      apiKey: 'sk-test',
    })
    const global = await listAgentModelSettings({ root: props.global })
    assert.ok(global.configuredProviders.includes('DeepSeek'))
    const second = await listAgentModelSettings({ root: props.second })
    assert.ok(second.configuredProviders.includes('DeepSeek'))

    const deepseek = global.models.find((model) => model.providerName === 'DeepSeek')
    assert.ok(deepseek)
    await setDefaultAgentModel({ root: props.first, id: deepseek.id })
    assert.equal(
      (await listAgentModelSettings({ root: props.first })).defaultModelId,
      deepseek.id,
    )
    assert.equal(
      (await listAgentModelSettings({ root: props.global })).defaultModelId,
      global.defaultModelId,
    )
  })
})

test('model ordering belongs to the shared provider accounts and preserves project defaults', async () => {
  await withDesktopSettings(async (props) => {
    await importProviderModel({
      root: props.global,
      providerName: 'OpenAI',
      modelId: 'gpt-6.1-terra',
      label: 'Terra',
    })
    await importProviderModel({
      root: props.global,
      providerName: 'OpenAI',
      modelId: 'custom-third',
      label: 'Third',
    })
    await setDefaultAgentModel({ root: props.first, id: 'gpt-5.6-luna' })
    const order = ['gpt-6.1-terra', 'custom-third', 'gpt-5.6-luna']
    await reorderProviderModels({
      root: props.first,
      providerName: 'OpenAI',
      modelIds: order,
    })
    const global = await listAgentModelSettings({ root: props.global })
    const first = await listAgentModelSettings({ root: props.first })
    const second = await listAgentModelSettings({ root: props.second })
    for (const view of [global, first, second]) {
      assert.deepEqual(
        view.models
          .filter((model) => model.providerName === 'OpenAI')
          .map((model) => model.id),
        order,
      )
    }
    assert.equal(first.defaultModelId, 'gpt-5.6-luna')
    assert.equal(global.defaultModelId, 'gpt-6.1-terra')
    assert.equal(second.defaultModelId, global.defaultModelId)
  })
})

test('projects can keep their own accounts or share another project’s accounts', async () => {
  await withDesktopSettings(async (props) => {
    await writeProviderSource({ root: props.first, source: { type: 'own' } })
    await setProviderApiKey({
      root: props.first,
      providerName: 'DeepSeek',
      apiKey: 'sk-own',
    })
    assert.ok(
      !(
        await listAgentModelSettings({ root: props.global })
      ).configuredProviders.includes('DeepSeek'),
    )
    assert.ok(
      !(
        await listAgentModelSettings({ root: props.second })
      ).configuredProviders.includes('DeepSeek'),
    )

    const shared = await writeProviderSource({
      root: props.second,
      source: { type: 'project', path: props.first },
    })
    assert.equal(shared.providerRoot, props.first)
    assert.ok(
      (await listAgentModelSettings({ root: props.second })).configuredProviders.includes(
        'DeepSeek',
      ),
    )

    await assert.rejects(
      writeProviderSource({
        root: props.first,
        source: { type: 'project', path: props.second },
      }),
      /already uses this project/,
    )
    await assert.rejects(
      writeProviderSource({
        root: props.first,
        source: { type: 'project', path: props.first },
      }),
      /itself/,
    )
    await assert.rejects(
      writeProviderSource({ root: props.global, source: { type: 'own' } }),
      /always use their own/,
    )
  })
})

test('without the desktop global accounts every project keeps its own providers', () => {
  assert.equal(process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT, undefined)
  assert.deepEqual(readProviderSource({ root: tmpdir() }).source, { type: 'own' })
})

test('removing a project’s last own provider falls back to the global accounts', async () => {
  await withDesktopSettings(async (props) => {
    await setProviderApiKey({
      root: props.global,
      providerName: 'DeepSeek',
      apiKey: 'sk-global',
    })
    await writeProviderSource({ root: props.first, source: { type: 'own' } })
    await setProviderApiKey({
      root: props.first,
      providerName: 'DeepSeek',
      apiKey: 'sk-own',
    })
    assert.deepEqual(
      (await listAgentModelSettings({ root: props.first })).configuredProviders,
      ['DeepSeek'],
    )

    const after = await deleteAgentProvider({
      root: props.first,
      providerName: 'DeepSeek',
    })
    assert.deepEqual(readProviderSource({ root: props.first }).source, { type: 'global' })
    assert.deepEqual(after.configuredProviders, ['DeepSeek'])

    // A project on the global accounts cannot clear them for every other project.
    await assert.rejects(
      deleteAgentProvider({ root: props.first, providerName: 'DeepSeek' }),
      /last Agent Center provider/,
    )
    const global = await deleteAgentProvider({
      root: props.global,
      providerName: 'DeepSeek',
    })
    assert.deepEqual(global.configuredProviders, [])
  })
})

test('in the desktop app a conversation does not run on a provider that was never connected', async () => {
  await withDesktopSettings(async (props) => {
    const fallback = await resolveAgentModelConfig({ root: props.first, id: undefined })
    assert.equal(agentModelRuntimeError({ model: fallback }), aiProviderRequiredMessage)

    await setProviderApiKey({
      root: props.global,
      providerName: 'DeepSeek',
      apiKey: 'sk-global',
    })
    const { settings } = await readAgentModelSettings({ root: props.first })
    const deepseek = settings.models.find((model) => model.providerName === 'DeepSeek')
    const openai = settings.models.find((model) => model.providerName === 'OpenAI')
    assert.ok(deepseek && openai)
    assert.notEqual(
      agentModelRuntimeError({ model: deepseek }),
      aiProviderRequiredMessage,
    )
    assert.equal(agentModelRuntimeError({ model: openai }), aiProviderRequiredMessage)
  })
})

test('a conversation on a model the accounts never connected uses the Agent Center default', async () => {
  await withDesktopSettings(async (props) => {
    // No provider anywhere: keep the choice so readiness reports it.
    assert.deepEqual(
      await resolveAgentTypeModelDefault({
        root: props.first,
        typeId: 'task',
        builtIn: true,
        typeModelId: 'gpt-6.1-terra',
        typeEffort: 'medium',
      }),
      { modelId: 'gpt-6.1-terra', effort: 'medium' },
    )

    await setProviderApiKey({
      root: props.global,
      providerName: 'DeepSeek',
      apiKey: 'sk-global',
    })
    const view = await listAgentModelSettings({ root: props.first })
    const created = await resolveAgentTypeModelDefault({
      root: props.first,
      typeId: 'task',
      builtIn: true,
      typeModelId: 'gpt-6.1-terra',
      typeEffort: 'medium',
    })
    assert.equal(created.modelId, view.defaultModelId)
    const model = view.models.find((candidate) => candidate.id === created.modelId)
    assert.equal(model?.providerName, 'DeepSeek')
    assert.ok(model?.efforts?.includes(created.effort))

    // A connected model keeps its own choice.
    const { settings } = await readAgentModelSettings({ root: props.first })
    assert.deepEqual(
      connectedModelChoice({
        settings,
        modelId: created.modelId,
        effort: created.effort,
      }),
      created,
    )
  })
})

test('built-in types start on the project default; custom types keep their own model', async () => {
  await withDesktopSettings(async (props) => {
    await setProviderApiKey({
      root: props.global,
      providerName: 'DeepSeek',
      apiKey: 'sk-global',
    })
    await createAgentModel({
      root: props.global,
      input: {
        id: 'deepseek-pro-test',
        label: 'DeepSeek Pro test',
        provider: 'deepseek',
        providerName: 'DeepSeek',
        model: 'deepseek-pro',
        runtime: 'dsh',
        auth: { type: 'api-key', envKey: 'DEEPSEEK_API_KEY' },
        apiKey: 'sk-global',
        efforts: ['low', 'high'],
        defaultEffort: 'high',
      },
    })
    const deepseek = (await listAgentModelSettings({ root: props.first })).models.filter(
      (model) => model.providerName === 'DeepSeek' && model.enabled,
    )
    const typeModel = deepseek.find((model) => model.id === 'deepseek-flash')
    const chosen = deepseek.find((model) => model.id === 'deepseek-pro-test')
    assert.ok(typeModel && chosen)
    await setDefaultAgentModel({ root: props.first, id: chosen.id })
    const view = await listAgentModelSettings({ root: props.first })
    const input = {
      root: props.first,
      typeId: 'task',
      typeModelId: typeModel.id,
      typeEffort: typeModel.defaultEffort ?? 'medium',
    }

    assert.deepEqual(await resolveAgentTypeModelDefault({ ...input, builtIn: true }), {
      modelId: chosen.id,
      effort: view.defaultEffort,
    })
    assert.equal(
      (await resolveAgentTypeModelDefault({ ...input, builtIn: false })).modelId,
      typeModel.id,
    )

    // A per-type default still wins over the project default.
    await setAgentTypeDefault({
      root: props.first,
      typeId: 'task',
      modelId: typeModel.id,
    })
    assert.equal(
      (await resolveAgentTypeModelDefault({ ...input, builtIn: true })).modelId,
      typeModel.id,
    )
  })
})

test('feature agents and model lookups move off a provider that was never connected', async () => {
  await withDesktopSettings(async (props) => {
    await setProviderApiKey({
      root: props.global,
      providerName: 'DeepSeek',
      apiKey: 'sk-global',
    })
    const view = await listAgentModelSettings({ root: props.first })

    // A saved or requested OpenAI model resolves to the connected default.
    const resolved = await resolveAgentModelConfig({
      root: props.first,
      id: 'gpt-6.1-terra',
    })
    assert.equal(resolved.id, view.defaultModelId)
    assert.equal(resolved.providerName, 'DeepSeek')

    const created = await createFeatureAgent({
      root: props.first,
      featureId: props.firstFeatureId,
      input: { name: 'Builder', modelId: 'gpt-6.1-terra', effort: 'medium' },
    })
    const agent = created.agents.find((candidate) => candidate.name === 'Builder')
    assert.equal(agent?.modelId, view.defaultModelId)
    assert.ok(resolved.efforts?.includes(agent?.reasoningEffort ?? ''))
  })
})

test('commit messages report a missing provider instead of running an unconnected model', async () => {
  await withDesktopSettings(async (props) => {
    await assert.rejects(
      generateSourceControlMessage({ root: props.first }),
      (error: Error) => error.message === aiProviderRequiredMessage,
    )
  })
})

test('a project whose own accounts have no provider runs on the Agent Center accounts', async () => {
  await withDesktopSettings(async (props) => {
    await writeProviderSource({ root: props.first, source: { type: 'own' } })
    // No provider anywhere: the project reports a missing provider.
    const none = await resolveAgentModelConfig({ root: props.first, id: undefined })
    assert.equal(agentModelRuntimeError({ model: none }), aiProviderRequiredMessage)

    await setProviderApiKey({
      root: props.global,
      providerName: 'DeepSeek',
      apiKey: 'sk-global',
    })
    const view = await listAgentModelSettings({ root: props.first })
    assert.deepEqual(view.configuredProviders, ['DeepSeek'])
    const model = await resolveAgentModelConfig({
      root: props.first,
      id: 'gpt-6.1-terra',
    })
    assert.equal(model.providerName, 'DeepSeek')
    assert.notEqual(agentModelRuntimeError({ model }), aiProviderRequiredMessage)
  })
})

test('a saved choice shows the connected model it runs on, and no provider only when none exist', () => {
  const models = [
    { id: 'gpt-6.1-terra', enabled: true, efforts: ['low', 'medium', 'high'] },
    { id: 'claude-opus-5-5', enabled: true, efforts: ['low', 'medium', 'high'] },
  ]
  const input = {
    defaultModelId: 'claude-opus-5-5',
    defaultEffort: 'medium',
    modelId: followDefaultModelId,
    effort: 'high',
  }
  assert.equal(connectedModelFor({ ...input, models: [] }), null)
  assert.deepEqual(connectedModelFor({ ...input, models: models.slice(1) }), {
    modelId: 'claude-opus-5-5',
    effort: 'medium',
  })
  assert.deepEqual(connectedModelFor({ ...input, models, modelId: 'gpt-6.1-terra' }), {
    modelId: 'gpt-6.1-terra',
    effort: 'high',
  })
})

test('a legacy feature agent with no saved model follows the connected default', async () => {
  await withDesktopSettings(async (props) => {
    const legacy = readFeatureAgents({
      state: { updatedAt: new Date().toISOString() } as FeatureState,
    }).agents[0]
    assert.equal(legacy.modelId, followDefaultModelId)

    await setProviderApiKey({
      root: props.global,
      providerName: 'DeepSeek',
      apiKey: 'sk-global',
    })
    const view = await listAgentModelSettings({ root: props.first })
    const model = await resolveAgentModelConfig({ root: props.first, id: legacy.modelId })
    assert.equal(model.id, view.defaultModelId)
  })
})

test('projects inherit each Agent Center default until they override that one', async () => {
  await withDesktopSettings(async (props) => {
    await setProviderApiKey({
      root: props.global,
      providerName: 'DeepSeek',
      apiKey: 'sk-global',
    })
    await setCommitMessageEffort({ root: props.global, effort: 'low' })
    await setAgentTypeDefault({ root: props.global, typeId: 'task', effort: 'max' })

    await setCommitMessageEffort({ root: props.first, effort: 'high' })
    await setAgentTypeDefault({ root: props.first, typeId: 'reviewer', effort: 'low' })
    assert.deepEqual(
      (await listProjectDefaultOverrides({ root: props.first })).overrides,
      ['commitMessageEffort', 'typeDefaults:reviewer'],
    )

    // Later Agent Center changes still reach the defaults the project did not set.
    await setPlanningEffort({ root: props.global, effort: 'max' })
    await setCommitMessageEffort({ root: props.global, effort: 'max' })
    const project = await listAgentModelSettings({ root: props.first })
    assert.equal(project.planningEffort, 'max')
    assert.equal(project.commitMessageEffort, 'high')
    assert.equal(project.typeDefaults.task?.effort, 'max')
    assert.equal(project.typeDefaults.reviewer?.effort, 'low')

    const reset = await resetProjectDefaults({ root: props.first })
    assert.equal(reset.commitMessageEffort, 'max')
    assert.equal(reset.typeDefaults.reviewer, undefined)
    assert.deepEqual(
      (await listProjectDefaultOverrides({ root: props.first })).overrides,
      [],
    )
  })
})

test('a project that switches to its own accounts starts from the ones it used', async () => {
  await withDesktopSettings(async (props) => {
    await setProviderApiKey({
      root: props.global,
      providerName: 'DeepSeek',
      apiKey: 'sk-global',
    })
    await changeProviderSource({ root: props.first, source: { type: 'own' } })
    assert.deepEqual(
      (await listAgentModelSettings({ root: props.first })).configuredProviders,
      ['DeepSeek'],
    )

    await deleteAgentProvider({ root: props.first, providerName: 'DeepSeek' })
    // The project's change never reaches the Agent Center accounts it copied.
    assert.deepEqual(
      (await listAgentModelSettings({ root: props.global })).configuredProviders,
      ['DeepSeek'],
    )
  })
})

test('projects with saved providers use Agent Center until they choose their own again', async () => {
  await withDesktopSettings(async (props) => {
    await writeProviderSource({ root: props.first, source: { type: 'own' } })
    await setProviderApiKey({
      root: props.first,
      providerName: 'DeepSeek',
      apiKey: 'sk-own',
    })
    // Forget the choice, as for a project set up before Agent Center accounts.
    await rm(
      join(
        process.env.AGENT_CENTER_PROJECT_SETTINGS_DIR ?? '',
        createHash('sha256').update(props.first).digest('hex'),
        '.agent-center',
        'provider-source.json',
      ),
    )
    assert.deepEqual(readProviderSource({ root: props.first }).source, { type: 'global' })
    assert.equal(hasOwnProviderSettings({ root: props.first }).saved, true)
    assert.deepEqual(
      (await listAgentModelSettings({ root: props.first })).configuredProviders,
      [],
    )

    await changeProviderSource({ root: props.first, source: { type: 'own' } })
    assert.deepEqual(
      (await listAgentModelSettings({ root: props.first })).configuredProviders,
      ['DeepSeek'],
    )
  })
})
