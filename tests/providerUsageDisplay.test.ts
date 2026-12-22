import assert from 'node:assert/strict'
import test from 'node:test'

import {
  effectiveUsageWindows,
  formatProviderUsage,
  formatResetCountdown,
  hasConfiguredProvider,
  selectUsageProviders,
  visibleUsageWindows,
} from '../src/modules/providers/ui/ProviderUsageStatus/utils/providerUsageDisplay'
import { defaultAgentModelSettings } from '../src/modules/providers/core/agentModels/agentModels'
import type { AgentModelSettingsView } from '../src/schemas/agentModel.schema'

test('formats remaining usage and available balances', () => {
  assert.equal(
    formatProviderUsage({
      usage: {
        kind: 'limits',
        windows: [
          { minutes: 300, usedPercent: 32, resetsAt: null },
          { minutes: 10080, usedPercent: 40, resetsAt: null },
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
  assert.deepEqual(
    formatProviderUsage({
      usage: { kind: 'balance', balances: [{ currency: 'USD', total: '12.50' }] },
    }).detail,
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

test('the title bar hides the weekly window until it is exhausted', () => {
  const now = Date.UTC(2026, 0, 1, 12, 0, 0)
  const usage = {
    kind: 'limits' as const,
    windows: [
      { minutes: 300, usedPercent: 100, resetsAt: (now + 3 * 3600 * 1000) / 1000 },
      { minutes: 10080, usedPercent: 14, resetsAt: (now + 72 * 3600 * 1000) / 1000 },
    ],
  }
  // The compact label only names the 5-hour window while the weekly has room.
  assert.equal(formatProviderUsage({ usage, now }).text, '5-hour 0% left · resets in 3h')
  // The tooltip keeps the weekly window, so hovering still tells the whole story.
  assert.equal(
    formatProviderUsage({ usage, now }).detail,
    '5-hour 0% left · resets in 3h · Weekly 86% left · resets in 3d',
  )
  assert.equal(
    formatProviderUsage({
      usage: {
        kind: 'limits',
        windows: [
          { minutes: 300, usedPercent: 20, resetsAt: null },
          { minutes: 10080, usedPercent: 99.4, resetsAt: null },
        ],
      },
      now,
    }).text,
    '5-hour 80% left',
  )
  // A provider that only reports a weekly window still shows it.
  assert.equal(
    formatProviderUsage({
      usage: {
        kind: 'limits',
        windows: [{ minutes: 10080, usedPercent: 14, resetsAt: null }],
      },
      now,
    }).text,
    'Weekly 86% left',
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

test('an exhausted weekly limit reads as 0% left until the weekly reset', () => {
  const now = Date.parse('2026-11-24T12:00:00Z')
  const weeklyReset = now / 1000 + (3 * 24 + 19) * 3600
  const usage = {
    kind: 'limits' as const,
    windows: [
      { minutes: 300, usedPercent: 0, resetsAt: now / 1000 + 5 * 3600 },
      { minutes: 10080, usedPercent: 100, resetsAt: weeklyReset },
    ],
  }
  // The exhausted weekly limit hides the shorter windows it blocks.
  assert.equal(
    formatProviderUsage({ usage, now }).text,
    'Weekly 0% left · resets in 3d 19h',
  )
  assert.equal(
    formatProviderUsage({ usage, now }).detail,
    'Weekly 0% left · resets in 3d 19h',
  )
  assert.deepEqual(
    visibleUsageWindows(effectiveUsageWindows({ windows: usage.windows })).windows.map(
      (window) => window.minutes,
    ),
    [10080],
  )
  const effective = effectiveUsageWindows({ windows: usage.windows })
  assert.deepEqual(effective.windows[0], {
    minutes: 300,
    remaining: 0,
    resetsAt: weeklyReset,
    blockedByWeekly: true,
  })
  assert.equal(effective.weeklyExhausted?.resetsAt, weeklyReset)
  // With weekly room left, the 5-hour window keeps its own numbers.
  const open = effectiveUsageWindows({
    windows: [
      { minutes: 300, usedPercent: 20, resetsAt: null },
      { minutes: 10080, usedPercent: 99.4, resetsAt: null },
    ],
  })
  assert.equal(open.weeklyExhausted, null)
  assert.equal(open.windows[0]?.remaining, 80)
})
