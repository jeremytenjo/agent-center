import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { chmod, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { discoverProviderModels } from '../src/core/agents/agentModelSettings/discoverModels'

import { createTempRepository } from './helpers/fixtures'

const fakeCodex = `#!/usr/bin/env node
const readline = require('node:readline')
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let message
  try { message = JSON.parse(line) } catch { return }
  if (!message.id) return
  const reply = (result) => console.log(JSON.stringify({ id: message.id, result }))
  if (message.method === 'initialize') reply({})
  else if (message.method === 'account/read') reply({ account: { type: 'chatgpt' }, requiresOpenaiAuth: true })
  else if (message.method === 'model/list') reply({ data: [
    { id: 'gpt-6.1-terra', displayName: 'GPT-6.1 Terra', description: 'Terra description', hidden: false, supportedReasoningEfforts: [{ reasoningEffort: 'low', description: 'Fast' }, { reasoningEffort: 'high', description: 'Deep' }], defaultReasoningEffort: 'high' },
    { id: 'gpt-6.1-sol', displayName: 'GPT-6.1-Sol', hidden: false },
    { id: 'gpt-6.1-secret', displayName: 'Secret', hidden: true },
  ] })
  else console.log(JSON.stringify({ id: message.id, error: { message: 'unexpected method' } }))
})
`

test('loads model names from the Codex provider API', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-codex-models')
  await writeFile(executable, fakeCodex)
  await chmod(executable, 0o755)
  try {
    const models = await discoverProviderModels({
      root: fixture.root,
      provider: 'openai',
      runtime: 'codex',
      auth: { type: 'cli' },
      command: executable,
    })
    assert.deepEqual(
      models.map((model) => model.id),
      ['gpt-6.1-terra', 'gpt-6.1-sol'],
    )
    assert.equal(models[0]?.name, 'GPT-6.1 Terra')
    assert.equal(models[0]?.description, 'Terra description')
    assert.deepEqual(models[0]?.efforts, ['low', 'high'])
    assert.equal(models[0]?.defaultEffort, 'high')
  } finally {
    await fixture.cleanup()
  }
})

test('loads and names DeepSeek models from its models API', async () => {
  const fixture = await createTempRepository()
  const server = createServer((request, response) => {
    if (request.headers.authorization !== 'Bearer test-key') {
      response.statusCode = 401
      response.end('unauthorized')
      return
    }
    response.setHeader('content-type', 'application/json')
    response.end(
      JSON.stringify({
        data: [
          { id: 'deepseek-v4-flash' },
          { id: 'deepseek-chat', name: 'DeepSeek Chat' },
        ],
      }),
    )
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    const models = await discoverProviderModels({
      root: fixture.root,
      provider: 'deepseek',
      runtime: 'dsh',
      auth: { type: 'api-key', envKey: 'DEEPSEEK_API_KEY' },
      apiKey: 'test-key',
      baseUrl: `http://127.0.0.1:${port}`,
    })
    assert.deepEqual(
      models.map((model) => model.id),
      ['deepseek-v4-flash', 'deepseek-chat'],
    )
    assert.equal(models[0]?.name, 'DeepSeek V4 Flash')
    assert.equal(models[1]?.name, 'DeepSeek Chat')
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await fixture.cleanup()
  }
})

const fakeClaude = `#!/usr/bin/env node
const readline = require('node:readline')
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line)
  if (message.type !== 'control_request' || message.request.subtype !== 'initialize') return
  console.log(JSON.stringify({ type: 'system', subtype: 'hook_started' }))
  console.log(JSON.stringify({ type: 'control_response', response: {
    subtype: 'success', request_id: message.request_id, response: { models: [
      { value: 'default', resolvedModel: 'claude-opus-5-6', displayName: 'Default (recommended)' },
      { value: 'opus', resolvedModel: 'claude-opus-5-6', displayName: 'Opus 5.6', description: 'For complex work', supportedEffortLevels: ['low', 'high', 'max'] },
      { value: 'claude-opus-5-6', resolvedModel: 'claude-opus-5-6', displayName: 'Opus 5.6' },
      { value: 'claude-haiku-4-5-20251001', resolvedModel: 'claude-haiku-4-5-20251001', displayName: 'Haiku 4.5' },
    ] } } }))
})
`

test('loads Claude models from the Claude Code CLI', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-claude-models')
  await writeFile(executable, fakeClaude)
  await chmod(executable, 0o755)
  try {
    const models = await discoverProviderModels({
      root: fixture.root,
      provider: 'anthropic',
      runtime: 'claude',
      auth: { type: 'cli' },
      command: executable,
    })
    assert.deepEqual(models, [
      {
        id: 'claude-opus-5-6',
        name: 'Claude Opus 5.6',
        description: 'For complex work',
        efforts: ['low', 'high', 'max'],
        defaultEffort: 'high',
      },
      { id: 'claude-haiku-4-5-20251001', name: 'Claude Haiku 4.5' },
    ])
  } finally {
    await fixture.cleanup()
  }
})
