import assert from 'node:assert/strict'
import test from 'node:test'

import {
  formatProviderUsage,
  formatResetCountdown,
  hasConfiguredProvider,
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

test('detects when a project has no ready provider', () => {
  const settings = {
    ...defaultAgentModelSettings,
    configuredProviders: ['OpenAI', 'DeepSeek'],
    models: defaultAgentModelSettings.models.map((model) => ({
      ...model,
      hasApiKey: false,
      ready: false,
      commandAvailable: true,
      resolvedCommand: 'test',
    })),
  } as AgentModelSettingsView
  assert.equal(hasConfiguredProvider({ settings }).configured, false)
  settings.models = settings.models.map((model) => ({
    ...model,
    ready: true,
  }))
  assert.equal(hasConfiguredProvider({ settings }).configured, true)
})

test('selects one enabled default model for each configured provider', () => {
  const settings = {
    ...defaultAgentModelSettings,
    configuredProviders: ['OpenAI', 'DeepSeek'],
    // The settings view only lists models of configured providers.
    models: defaultAgentModelSettings.models
      .filter((model) => ['OpenAI', 'DeepSeek'].includes(model.providerName))
      .map((model) => ({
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

test('skips providers that are not set up yet', () => {
  const settings = {
    ...defaultAgentModelSettings,
    configuredProviders: ['OpenAI', 'DeepSeek'],
    models: defaultAgentModelSettings.models.map((model) => ({
      ...model,
      hasApiKey: false,
      ready: model.provider === 'openai',
      commandAvailable: true,
      resolvedCommand: 'test',
    })),
  } as AgentModelSettingsView
  assert.deepEqual(
    selectUsageProviders({ settings }).models.map((model) => model.providerName),
    ['OpenAI'],
  )
})

test('shows the time until reset when a usage window is exhausted', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0)
  const resetsAt = (now + (2 * 60 + 14) * 60_000) / 1000
  assert.equal(
    formatProviderUsage({
      usage: {
        kind: 'limits',
        windows: [{ minutes: 300, usedPercent: 100, resetsAt }],
      },
      now,
    }).text,
    '5-hour 0% left · resets in 2h 14m',
  )
  assert.equal(
    formatProviderUsage({
      usage: {
        kind: 'limits',
        windows: [{ minutes: 300, usedPercent: 32, resetsAt }],
      },
      now,
    }).text,
    '5-hour 68% left',
  )
  assert.equal(
    formatProviderUsage({
      usage: {
        kind: 'limits',
        windows: [{ minutes: 300, usedPercent: 100, resetsAt: null }],
      },
      now,
    }).text,
    '5-hour 0% left',
  )
})

test('formats reset countdowns from under a minute to days', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0)
  const at = (minutes: number): number => (now + minutes * 60_000) / 1000
  assert.equal(formatResetCountdown({ resetsAt: at(0.5), now }), 'under a minute')
  assert.equal(formatResetCountdown({ resetsAt: at(30), now }), '30m')
  assert.equal(formatResetCountdown({ resetsAt: at(120), now }), '2h')
  assert.equal(formatResetCountdown({ resetsAt: at(2 * 60 + 14), now }), '2h 14m')
  assert.equal(formatResetCountdown({ resetsAt: at(3 * 24 * 60 + 4 * 60), now }), '3d 4h')
  assert.equal(formatResetCountdown({ resetsAt: at(24 * 60), now }), '1d')
})
