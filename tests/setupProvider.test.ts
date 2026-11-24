import assert from 'node:assert/strict'
import test from 'node:test'

import {
  projectSetupMessages,
  providerSetupMessage,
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

test('prefers the project default when several providers are ready', () => {
  const other: AgentModelSummary = {
    ...model,
    id: 'gpt-6.1-terra',
    label: 'GPT-6.1 Terra',
    shortName: 'Terra',
    description: 'OpenAI model.',
    provider: 'openai',
    providerName: 'OpenAI',
    model: 'gpt-6.1-terra',
    runtime: 'codex',
    auth: { type: 'cli' },
  }
  const result = readSetupProvider({
    ...settings,
    defaultModelId: other.id,
    models: [model, other],
  })
  assert.equal(result.ready, true)
  assert.equal(result.model?.id, other.id)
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
    ],
  })
  assert.deepEqual(result.messages.slice(0, 1), [
    '**No agent-center.config.ts**\n\nAdd a project config so Agent Center knows the preview settings.',
  ])
  assert.equal(result.messages.length, 2)
  assert.match(result.messages[1]!, /Where should the file live\?/)
  assert.match(result.messages[1]!, /Which npm script starts the dev server\?/)
  assert.match(result.messages[1]!, /preview\.npmScript/)
  assert.match(result.messages[1]!, /Should agents use separate worktrees\?/)
  assert.doesNotMatch(result.messages[1]!, /features/i)
  assert.match(result.messages[1]!, /I’ll create the config/)
  assert.match(result.messages[1]!, /defineAgentCenterConfig/)
  assert.match(result.messages[1]!, /PORT/)
  assert.match(result.messages[1]!, /@feature-manager\/schemas\/define/)
})

test('does not ask config questions when only other setup work remains', () => {
  const result = projectSetupMessages({
    issues: [
      {
        id: 'dev',
        title: 'No dev or preview script',
        detail:
          'Add a dev script or configure preview.command so the project can run in the browser.',
      },
    ],
  })
  assert.equal(result.messages.length, 1)
  assert.doesNotMatch(result.messages[0]!, /Where should the file live/)
})

test('welcomes support questions when project setup is complete', () => {
  const result = projectSetupMessages({ issues: [] })
  assert.equal(result.messages.length, 1)
  assert.match(result.messages[0]!, /Agent Center/)
  assert.match(result.messages[0]!, /Everything is set up/)
  assert.match(result.messages[0]!, /Project settings/)
  assert.match(result.messages[0]!, /updates, migrations/)
})

test('the provider question is a message with project actions', () => {
  assert.match(providerSetupMessage.text, /Which AI provider should this project use\?/)
  assert.deepEqual(
    providerSetupMessage.ctas?.map((cta) => cta.action),
    ['setup-provider:openai', 'setup-provider:deepseek'],
  )
  assert.deepEqual(
    providerSetupMessage.ctas?.map((cta) => cta.label),
    ['OpenAI', 'DeepSeek'],
  )
})
