import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SWRConfig } from 'swr'
import test from 'node:test'

import { ProviderUsageStatus } from '../src/modules/providers/ui/ProviderUsageStatus/ProviderUsageStatus'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../src/schemas/agentModel.schema'

const model: AgentModelSummary = {
  id: 'deepseek-flash',
  label: 'DeepSeek Flash',
  shortName: 'Flash',
  description: 'Fast DeepSeek model.',
  provider: 'deepseek',
  providerName: 'DeepSeek',
  model: 'deepseek-flash',
  runtime: 'dsh',
  auth: { type: 'api-key', envKey: 'DEEPSEEK_API_KEY' },
  command: null,
  enabled: true,
  hasApiKey: true,
  ready: true,
  commandAvailable: false,
  resolvedCommand: '',
}

const settings: AgentModelSettingsView = {
  codexAccountId: null,
  claudeAccount: 'machine',
  configuredProviders: ['DeepSeek'],
  defaultModelId: model.id,
  defaultEffort: 'medium',
  commitMessageModelId: model.id,
  commitMessageEffort: 'medium',
  guideModelId: model.id,
  guideEffort: 'medium',
  planningModelId: model.id,
  planningEffort: 'medium',
  providerDefaults: { DeepSeek: model.id },
  typeDefaults: {},
  models: [model],
}

test('links provider usage to the AI provider settings page', () => {
  const html = renderToStaticMarkup(
    createElement(
      SWRConfig,
      {
        value: {
          fallback: {
            '/api/agent-models': settings,
            [`/api/agent-models/usage?modelId=${model.id}`]: {
              usage: {
                kind: 'balance',
                balances: [{ currency: 'USD', total: '1.97' }],
              },
            },
          },
        },
      },
      createElement(ProviderUsageStatus),
    ),
  )
  assert.match(html, /href="#\/agent-center\/settings\/general"/)
  assert.match(html, /1.97 USD left/)
  assert.match(html, /Open AI provider settings/)
  assert.match(html, /app-region:no-drag/)
})

test('shows the weekly window in the title bar only once it is exhausted', () => {
  const claudeModel: AgentModelSummary = {
    id: 'claude-opus-5-5',
    label: 'Claude Opus 5.5',
    shortName: 'Opus',
    description: 'Most capable Claude model for complex agent work.',
    provider: 'anthropic',
    providerName: 'Claude',
    model: 'claude-opus-5-5',
    runtime: 'claude',
    auth: { type: 'cli' },
    command: null,
    enabled: true,
    efforts: ['low', 'medium', 'high'],
    defaultEffort: 'high',
    hasApiKey: false,
    ready: true,
    commandAvailable: true,
    resolvedCommand: 'claude',
  }
  const claudeSettings: AgentModelSettingsView = {
    ...settings,
    configuredProviders: ['Claude'],
    defaultModelId: claudeModel.id,
    providerDefaults: { Claude: claudeModel.id },
    models: [claudeModel],
  }
  const now = Date.now() / 1000
  const html = renderToStaticMarkup(
    createElement(
      SWRConfig,
      {
        value: {
          fallback: {
            '/api/agent-models': claudeSettings,
            [`/api/agent-models/usage?modelId=${claudeModel.id}`]: {
              usage: {
                kind: 'limits',
                windows: [
                  { minutes: 300, usedPercent: 100, resetsAt: now + 3 * 3600 },
                  { minutes: 10080, usedPercent: 14, resetsAt: now + 72 * 3600 },
                ],
              },
            },
          },
        },
      },
      createElement(ProviderUsageStatus),
    ),
  )
  // The visible label is the span after the provider logo.
  const shownLabel = (markup: string): string =>
    markup.match(/<\/svg><span[^>]*>([^<]*)<\/span>/)?.[1] ?? ''
  const label = shownLabel(html)
  assert.match(label, /^5-hour 0% left · resets in 3h/)
  assert.doesNotMatch(label, /Weekly/)
  // The tooltip carries the weekly reset even while that window has room left.
  assert.match(html, /Weekly 86% left · resets in 3d/)

  const exhausted = renderToStaticMarkup(
    createElement(
      SWRConfig,
      {
        value: {
          fallback: {
            '/api/agent-models': claudeSettings,
            [`/api/agent-models/usage?modelId=${claudeModel.id}`]: {
              usage: {
                kind: 'limits',
                windows: [
                  { minutes: 300, usedPercent: 0, resetsAt: now + 5 * 3600 },
                  { minutes: 10080, usedPercent: 100, resetsAt: now + 72 * 3600 },
                ],
              },
            },
          },
        },
      },
      createElement(ProviderUsageStatus),
    ),
  )
  // An exhausted weekly limit hides the shorter window it blocks.
  const exhaustedLabel = shownLabel(exhausted)
  assert.match(exhaustedLabel, /^Weekly 0% left · resets in/)
  assert.doesNotMatch(exhaustedLabel, /5-hour/)
})

test('links to provider configuration when the project has no ready provider', () => {
  const unconfigured = {
    ...settings,
    models: settings.models.map((model) => ({
      ...model,
      ready: false,
      hasApiKey: false,
    })),
  }
  const html = renderToStaticMarkup(
    createElement(
      SWRConfig,
      { value: { fallback: { '/api/agent-models': unconfigured } } },
      createElement(ProviderUsageStatus),
    ),
  )
  assert.match(html, /Configure AI providers/)
  assert.match(html, /href="#\/agent-center\/settings\/general"/)
  assert.doesNotMatch(html, /1.97 USD left/)
})
