import assert from 'node:assert/strict'
import test from 'node:test'

import {
  providerUsageKey,
  providerUsageSupported,
} from '../src/modules/providers/lib/useProviderUsage/useProviderUsage'
import type { AgentModelSummary } from '../src/schemas/agentModel.schema'

const base: AgentModelSummary = {
  id: 'gpt-6.1-terra',
  label: 'GPT-6.1 Terra',
  shortName: 'Terra',
  description: 'Frontier reasoning for demanding agent work.',
  provider: 'openai',
  providerName: 'OpenAI',
  model: 'gpt-6.1-terra',
  runtime: 'codex',
  auth: { type: 'cli' },
  command: null,
  enabled: true,
  hasApiKey: false,
  ready: true,
  commandAvailable: true,
  resolvedCommand: 'codex',
}

test('only providers with a readable usage source request usage', () => {
  assert.deepEqual(providerUsageSupported({ model: base }), { supported: true })
  assert.deepEqual(
    providerUsageSupported({
      model: {
        ...base,
        auth: { type: 'api-key', envKey: 'OPENAI_API_KEY' },
        hasApiKey: true,
      },
    }),
    { supported: false },
  )
  assert.deepEqual(
    providerUsageSupported({
      model: {
        ...base,
        provider: 'deepseek',
        providerName: 'DeepSeek',
        runtime: 'dsh',
        auth: { type: 'api-key', envKey: 'DEEPSEEK_API_KEY' },
        hasApiKey: true,
      },
    }),
    { supported: true },
  )
  assert.deepEqual(
    providerUsageSupported({
      model: {
        ...base,
        provider: 'anthropic',
        providerName: 'Claude',
        runtime: 'claude',
      },
    }),
    { supported: true },
  )
  assert.deepEqual(
    providerUsageSupported({
      model: {
        ...base,
        provider: 'google',
        providerName: 'Antigravity',
        runtime: 'antigravity',
      },
    }),
    { supported: true },
  )
})

test('usage requests share one encoded SWR key per model', () => {
  assert.deepEqual(providerUsageKey({ modelId: 'claude/opus 5' }), {
    key: '/api/agent-models/usage?modelId=claude%2Fopus%205',
  })
})
