import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  connectClaudeProvider,
  writeAgentModelSettings,
} from '../src/core/agents/agentModelSettings/agentModelSettings'
import { createKnowledgeModel } from '../src/core/knowledge/runKnowledgeModel/runKnowledgeModel'
import type { AgentModelConfig } from '../src/schemas/agentModel.schema'

test('uses configured provider and model with tool-free payloads and provider usage', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'knowledge-transport-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const models = [
    { provider: 'openai', runtime: 'codex' },
    { provider: 'anthropic', runtime: 'claude' },
    { provider: 'deepseek', runtime: 'dsh' },
  ].map((entry): AgentModelConfig => ({
    id: entry.provider,
    label: entry.provider,
    shortName: entry.provider,
    description: '',
    providerName: entry.provider,
    model: entry.provider + '-fixture',
    command: null,
    provider: entry.provider as AgentModelConfig['provider'],
    runtime: entry.runtime as AgentModelConfig['runtime'],
    auth: { type: 'api-key', envKey: 'KNOWLEDGE_FIXTURE_KEY' },
    apiKey: 'fixture-key',
    enabled: true,
  }))
  await writeAgentModelSettings({
    root,
    settings: {
      schemaVersion: 1,
      defaultModelId: 'openai',
      defaultEffort: 'medium',
      codexAccountId: null,
      configuredProviders: models.map((model) => model.providerName),
      providerDefaults: {},
      typeDefaults: {},
      typeFallbacks: {},
      models,
    },
  })
  const usage = { input_tokens: 17, output_tokens: 7 }
  const text = '{"claims":[]}'
  const requests: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push(url)
    const body = JSON.parse(String(init.body))
    assert.equal(body.tools, undefined)
    assert.equal(init.redirect, 'error')
    const headers = init.headers as Headers
    if (url.includes('openai.com')) {
      assert.equal(body.model, 'openai-fixture')
      assert.equal(body.store, false)
      assert.equal(headers.get('authorization'), 'Bearer fixture-key')
      return Response.json({
        status: 'completed',
        output: [{ content: [{ type: 'output_text', text }] }],
        usage,
      })
    }
    if (url.includes('anthropic.com')) {
      assert.equal(body.model, 'anthropic-fixture')
      assert.equal(headers.get('x-api-key'), 'fixture-key')
      return Response.json({
        stop_reason: 'end_turn',
        content: [{ type: 'text', text }],
        usage,
      })
    }
    assert.equal(body.model, 'deepseek-fixture')
    return Response.json({
      choices: [{ finish_reason: 'stop', message: { content: text } }],
      usage: { prompt_tokens: 17, completion_tokens: 7 },
    })
  })
  const results = await Promise.all(
    models.map((model) =>
      createKnowledgeModel({ root, modelId: model.id }).execute({
        operation: 'extraction',
        prompt: 'Fixture input',
      }),
    ),
  )
  assert.equal(requests.length, 3)
  assert.deepEqual(
    results.map((result) => result.provider),
    ['openai', 'anthropic', 'deepseek'],
  )
  assert.ok(
    results.every(
      (result) =>
        result.text === text && result.inputTokens === 17 && result.outputTokens === 7,
    ),
  )
})

test('an existing Claude sign-in runs the shared isolated text path with cached usage', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'knowledge-subscription-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const executable = join(root, 'claude-fixture')
  await writeFile(
    executable,
    `#!/usr/bin/env node
const assert = require('node:assert/strict')
const args = process.argv.slice(2)
if (args[0] === 'auth') {
  console.log(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'pro' }))
} else {
  assert.equal(args[args.indexOf('--tools') + 1], '')
  assert.equal(args[args.indexOf('--disallowedTools') + 1], '*')
  assert.ok(args.includes('--restricted'))
  assert.ok(args.includes('--no-session-persistence'))
  assert.ok(!process.env.ANTHROPIC_API_KEY)
  assert.notEqual(process.cwd(), ${JSON.stringify(root)})
  process.stdin.resume()
  process.stdin.on('end', () => console.log(JSON.stringify({
    result: '{"claims":[]}',
    usage: { input_tokens: 10, output_tokens: 7, cache_read_input_tokens: 14, cache_creation_input_tokens: 3 },
  })))
}
`,
    { mode: 0o755 },
  )
  const priorCommand = process.env.AC_CLAUDE_COMMAND
  const priorKey = process.env.ANTHROPIC_API_KEY
  process.env.AC_CLAUDE_COMMAND = executable
  process.env.ANTHROPIC_API_KEY = 'synthetic-key-must-stay-in-parent'
  t.after(() => {
    if (priorCommand === undefined) delete process.env.AC_CLAUDE_COMMAND
    else process.env.AC_CLAUDE_COMMAND = priorCommand
    if (priorKey === undefined) delete process.env.ANTHROPIC_API_KEY
    else process.env.ANTHROPIC_API_KEY = priorKey
  })
  const settings = await connectClaudeProvider({ root, account: 'machine' })
  const { execute } = createKnowledgeModel({ root, modelId: settings.defaultModelId })
  const result = await execute({
    operation: 'extraction',
    prompt: 'Synthetic subscription test',
  })
  assert.equal(result.mechanism, 'authenticated-cli')
  assert.equal(result.inputTokens, 27)
  assert.equal(result.outputTokens, 7)
  assert.equal(result.cachedTokens, 14)
})
