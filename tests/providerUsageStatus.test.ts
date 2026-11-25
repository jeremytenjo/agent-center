import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { SWRConfig } from 'swr'
import test from 'node:test'

import { ProviderUsageStatus } from '../src/components/ProviderUsageStatus/ProviderUsageStatus'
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
