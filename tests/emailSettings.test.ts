import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  importProviderModel,
  listAgentModelSettings,
  setDefaultAgentEffort,
  syncAgentModelEfforts,
} from '../src/core/agents/agentModelSettings/agentModelSettings'
import {
  getEmailSettings,
  resolveEmailAgentModel,
  updateEmailSettings,
} from '../src/modules/email/core/emailSettings/emailSettings'
import { createTempRepository } from './helpers/fixtures'

const withModels = async (run: (root: string) => Promise<void>) => {
  const fixture = await createTempRepository()
  try {
    await importProviderModel({
      root: fixture.root,
      providerName: 'OpenAI',
      modelId: 'gpt-5.6-luna',
      label: 'GPT-5.6 Luna',
    })
    await syncAgentModelEfforts({
      root: fixture.root,
      models: [{ id: 'gpt-5.6-luna', efforts: ['low', 'xhigh'], defaultEffort: 'low' }],
    })
    await run(fixture.root)
  } finally {
    await fixture.cleanup()
  }
}

test('the email agent uses the main default model until a model is chosen', async () => {
  await withModels(async (root) => {
    await setDefaultAgentEffort({ root, effort: 'high' })
    const models = await listAgentModelSettings({ root })
    const view = await getEmailSettings({ root })
    assert.equal(view.agentSearch.usesDefault, true)
    assert.equal(view.agentSearch.modelId, models.defaultModelId)
    assert.equal(view.agentSearch.effort, 'high')
    assert.ok(view.models.some((model) => model.id === 'gpt-5.6-luna'))
    assert.deepEqual(await resolveEmailAgentModel({ root }), {
      modelId: models.defaultModelId,
      effort: 'high',
    })
  })
})

test('choosing a model and effort saves them, and a reset returns to the default', async () => {
  await withModels(async (root) => {
    const chosen = await updateEmailSettings({
      root,
      input: { agentSearchModelId: 'gpt-5.6-luna' },
    })
    assert.deepEqual(chosen.agentSearch, {
      modelId: 'gpt-5.6-luna',
      effort: 'low',
      efforts: ['low', 'xhigh'],
      usesDefault: false,
    })
    const effort = await updateEmailSettings({
      root,
      input: { agentSearchEffort: 'xhigh' },
    })
    assert.equal(effort.agentSearch.effort, 'xhigh')
    assert.deepEqual(await resolveEmailAgentModel({ root }), {
      modelId: 'gpt-5.6-luna',
      effort: 'xhigh',
    })
    assert.deepEqual(
      JSON.parse(
        await readFile(join(root, '.agent-center', 'email-settings.json'), 'utf8'),
      ),
      {
        schemaVersion: 1,
        agentSearchModelId: 'gpt-5.6-luna',
        agentSearchEffort: 'xhigh',
      },
    )

    const reset = await updateEmailSettings({ root, input: { agentSearchModelId: null } })
    assert.equal(reset.agentSearch.usesDefault, true)
    assert.notEqual(reset.agentSearch.modelId, 'gpt-5.6-luna')
  })
})

test('refuses a disabled model or an effort the model does not support', async () => {
  await withModels(async (root) => {
    await assert.rejects(
      updateEmailSettings({ root, input: { agentSearchModelId: 'not-a-model' } }),
      /enabled model/,
    )
    await updateEmailSettings({ root, input: { agentSearchModelId: 'gpt-5.6-luna' } })
    await assert.rejects(
      updateEmailSettings({ root, input: { agentSearchEffort: 'medium' } }),
      /supports low, xhigh/,
    )
  })
})
