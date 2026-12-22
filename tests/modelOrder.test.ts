import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import { createTempRepository } from './helpers/fixtures'
import { groupAgentModels } from '../src/modules/providers/core/agentModels/agentModels'
import type { AgentModelSettingsView } from '../src/schemas/agentModel.schema'
import {
  importProviderModel,
  setProviderDefaultAgentModel,
} from '../src/core/agents/agentModelSettings/agentModelSettings'
import { agentCenterApiPlugin } from '../src/server/agentCenterApi'

test('provider model order persists, keeps the default first, and rejects invalid lists', async () => {
  const fixture = await createTempRepository()
  const server = await createServer({
    configFile: false,
    root: fixture.root,
    plugins: [agentCenterApiPlugin({ root: fixture.root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  try {
    await importProviderModel({
      root: fixture.root,
      providerName: 'OpenAI',
      modelId: 'gpt-6.1-terra',
      label: 'Terra',
    })
    await importProviderModel({
      root: fixture.root,
      providerName: 'OpenAI',
      modelId: 'custom-third',
      label: 'Third',
    })
    await importProviderModel({
      root: fixture.root,
      providerName: 'DeepSeek',
      modelId: 'deepseek-flash',
      label: 'Flash',
    })
    await setProviderDefaultAgentModel({ root: fixture.root, id: 'gpt-5.6-luna' })
    await server.listen()
    const address = server.httpServer?.address()
    assert.ok(address && typeof address !== 'string')
    const url = `http://127.0.0.1:${address.port}/api/agent-models`
    const read = async (): Promise<AgentModelSettingsView> => (await fetch(url)).json()
    const order = (settings: AgentModelSettingsView) =>
      groupAgentModels({
        models: settings.models,
        providerDefaults: settings.providerDefaults,
      })
        .find((group) => group.label === 'OpenAI')
        ?.models.map((model) => model.id)
    const post = (modelIds: string[]) =>
      fetch(`${url}/provider/reorder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerName: 'OpenAI', modelIds }),
      })
    const initial = await read()
    assert.deepEqual(order(initial), ['gpt-5.6-luna', 'gpt-6.1-terra', 'custom-third'])
    const goodOrder = ['gpt-5.6-luna', 'custom-third', 'gpt-6.1-terra']
    const response = await post(goodOrder)
    assert.equal(response.status, 200)
    assert.deepEqual(order(await response.json()), goodOrder)
    assert.deepEqual(order(await read()), goodOrder)
    for (const bad of [
      ['custom-third', 'gpt-5.6-luna', 'gpt-6.1-terra'],
      ['gpt-5.6-luna', 'custom-third', 'custom-third'],
      ['gpt-5.6-luna', 'custom-third'],
      ['gpt-5.6-luna', 'custom-third', 'deepseek-flash'],
    ])
      assert.equal((await post(bad)).status, 400)
    const persisted = await read()
    assert.deepEqual(order(persisted), goodOrder)
    assert.deepEqual(
      persisted.models.filter((model) => model.providerName === 'DeepSeek'),
      initial.models.filter((model) => model.providerName === 'DeepSeek'),
    )
    assert.equal(persisted.defaultModelId, initial.defaultModelId)
    await setProviderDefaultAgentModel({ root: fixture.root, id: 'custom-third' })
    assert.deepEqual(order(await read()), [
      'custom-third',
      'gpt-5.6-luna',
      'gpt-6.1-terra',
    ])
  } finally {
    await server.close()
    await fixture.cleanup()
  }
})
