import assert from 'node:assert/strict'
import test from 'node:test'

import {
  projectSetupMessages,
  readSetupProvider,
} from '../src/lib/projectSetup/projectSetup'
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

test('uses the ready default model as the setup provider', () => {
  assert.equal(readSetupProvider(settings).ready, true)
  assert.equal(readSetupProvider(settings).model?.id, 'deepseek-flash')
})

test('requires a provider when the default model is missing or not ready', () => {
  assert.equal(readSetupProvider(undefined).ready, false)
  assert.equal(
    readSetupProvider({
      ...settings,
      models: [{ ...model, ready: false }],
    }).ready,
    false,
  )
  assert.equal(
    readSetupProvider({
      ...settings,
      models: [{ ...model, enabled: false }],
    }).ready,
    false,
  )
})

test('turns each missing setup item into one assistant message', () => {
  const result = projectSetupMessages({
    issues: [
      {
        id: 'config',
        title: 'No agent-center.config.ts',
        detail: 'Add a project config so Agent Center knows the preview settings.',
      },
      {
        id: 'features',
        title: 'No features directory',
        detail: 'Create the features directory to start planning features.',
      },
    ],
  })
  assert.deepEqual(result.messages, [
    '**No agent-center.config.ts**\n\nAdd a project config so Agent Center knows the preview settings.',
    '**No features directory**\n\nCreate the features directory to start planning features.',
  ])
})
