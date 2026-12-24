import assert from 'node:assert/strict'
import test from 'node:test'

import {
  configCreatedMessage,
  deriveProjectSetupIssues,
  projectSetupMessages,
  providerSetupMessage,
  setupHandoffMessage,
  setupIntroMessage,
  setupStepsMessage,
  readSetupProvider,
  setupModelChoice,
} from '../src/modules/projectSetup/lib/projectSetup/projectSetup'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../src/schemas/agentModel.schema'
import type { ProjectConfigView } from '../src/schemas/projectConfig.schema'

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

test('setup leads with why a provider is needed, never a list of problems', () => {
  const result = projectSetupMessages({
    issues: [{ id: 'git', title: 'Not a Git repository', detail: 'Run git init.' }],
    needsProvider: true,
  })
  assert.deepEqual(result.messages, [setupIntroMessage])
  assert.match(setupIntroMessage, /only thing Agent Center requires/)
  assert.doesNotMatch(result.messages.join('\n'), /Not a Git repository/)
})

test('a written default config is announced once, without asking questions', () => {
  const result = projectSetupMessages({ issues: [], configCreated: true })
  assert.deepEqual(result.messages, [configCreatedMessage])
  assert.match(configCreatedMessage, /agent-center\.config\.ts/)
  for (const jargon of [
    /preview\.npmScript/,
    /PORT/,
    /oxfmt/,
    /Where should the file live/,
  ])
    assert.doesNotMatch(configCreatedMessage, jargon)
})

test('remaining project steps get a short lead-in for their cards', () => {
  const result = projectSetupMessages({
    issues: [{ id: 'git', title: 'Not a Git repository', detail: 'Run git init.' }],
  })
  assert.deepEqual(result.messages, [setupStepsMessage])
})

test('welcomes support questions when project setup is complete', () => {
  const result = projectSetupMessages({ issues: [] })
  assert.equal(result.messages.length, 1)
  assert.match(result.messages[0]!, /Everything is set up/)
  assert.match(result.messages[0]!, /updates, migrations/)
})

test('the handoff asks the assistant to lead with one multi-select question', () => {
  assert.match(setupHandoffMessage, /one question/)
  assert.match(setupHandoffMessage, /pick several/)
  assert.match(setupHandoffMessage, /leave it for later/)
})

test('a missing config is set up without asking; a broken one is not overwritten', () => {
  const base = { diagnostics: [], config: {} } as unknown as ProjectConfigView
  assert.deepEqual(
    deriveProjectSetupIssues({
      config: { ...base, source: 'default' } as ProjectConfigView,
      isRepo: true,
    }).map((issue) => issue.id),
    ['config-missing'],
  )
  assert.deepEqual(
    deriveProjectSetupIssues({
      config: {
        ...base,
        source: 'config',
        diagnostics: [{ code: 'AC1', message: 'Bad export.', file: 'x' }],
      } as unknown as ProjectConfigView,
      isRepo: false,
    }).map((issue) => issue.id),
    ['git', 'config-invalid'],
  )
})

test('the provider reminder opens the provider picker', () => {
  assert.match(providerSetupMessage.text, /Connect an AI provider/)
  assert.deepEqual(
    providerSetupMessage.ctas?.map((cta) => cta.action),
    ['setup-provider:choose'],
  )
  assert.deepEqual(
    providerSetupMessage.ctas?.map((cta) => cta.label),
    ['Connect an AI provider'],
  )
})

test('the setup chat starts with the Agent Center Assistant type default', () => {
  const haiku: AgentModelSummary = {
    ...model,
    id: 'claude-haiku-5-5',
    defaultEffort: 'high',
  }
  const opus: AgentModelSummary = {
    ...model,
    id: 'claude-opus-5-5',
    defaultEffort: 'high',
  }
  const withTypeDefault: AgentModelSettingsView = {
    ...settings,
    defaultModelId: opus.id,
    models: [opus, haiku],
    typeDefaults: { 'setup-assistant': { modelId: haiku.id, effort: 'medium' } },
  }
  assert.deepEqual(setupModelChoice(withTypeDefault), {
    modelId: 'claude-haiku-5-5',
    effort: 'medium',
  })
  // A type default whose model cannot run falls back to a ready provider.
  assert.deepEqual(
    setupModelChoice({
      ...withTypeDefault,
      models: [opus, { ...haiku, ready: false }],
    }),
    { modelId: 'claude-opus-5-5', effort: 'high' },
  )
})
