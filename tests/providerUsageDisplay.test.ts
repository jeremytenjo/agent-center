import assert from 'node:assert/strict'
import test from 'node:test'

import {
  formatProviderUsage,
  selectUsageProviders,
} from '../src/components/ProviderUsageStatus/utils/providerUsageDisplay'
import { defaultAgentModelSettings } from '../src/lib/agentModels'
import type { AgentModelSettingsView } from '../src/schemas/agentModel.schema'

test('formats remaining usage and available balances', () => {
  assert.equal(
    formatProviderUsage({
      usage: {
        kind: 'limits',
        windows: [
          { minutes: 300, usedPercent: 32, resetsAt: null },
          { minutes: 10080, usedPercent: 110, resetsAt: null },
        ],
      },
    }).text,
    '5-hour 68% left',
  )
  assert.equal(
    formatProviderUsage({
      usage: { kind: 'balance', balances: [{ currency: 'USD', total: '12.50' }] },
    }).text,
    '12.50 USD left',
  )
})

test('selects one enabled default model for each configured provider', () => {
  const settings = {
    ...defaultAgentModelSettings,
    models: defaultAgentModelSettings.models.map((model) => ({
      ...model,
      hasApiKey: false,
      ready: true,
      commandAvailable: true,
      resolvedCommand: 'test',
    })),
  } as AgentModelSettingsView
  assert.deepEqual(
    selectUsageProviders({ settings }).models.map((model) => model.id),
    ['gpt-6.1-terra', 'deepseek-flash'],
  )
  settings.models = settings.models.filter((model) => model.provider !== 'deepseek')
  assert.deepEqual(
    selectUsageProviders({ settings }).models.map((model) => model.providerName),
    ['OpenAI'],
  )
})
