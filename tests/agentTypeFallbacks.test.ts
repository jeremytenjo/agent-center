import assert from 'node:assert/strict'
import test from 'node:test'

import {
  importProviderModel,
  listAgentModelSettings,
} from '../src/core/agents/agentModelSettings/agentModelSettings'
import { setAgentTypeFallbacks } from '../src/core/agents/agentModelSettings/agentModelDefaults/agentModelDefaults'
import { normalizeTypeFallbacks } from '../src/core/agents/agentModelSettings/normalizeTypeFallbacks/normalizeTypeFallbacks'
import {
  isOutOfCreditsFailure,
  listedFallbackModel,
} from '../src/modules/providers/core/modelFallback/modelFallback'
import {
  nextFallback,
  retryMessage,
} from '../src/server/agents/conversationRunner/retryOnCheaperModel/retryOnCheaperModel'
import type { AgentConversation } from '../src/schemas/agentType.schema'
import type { AgentModelConfig } from '../src/schemas/agentModel.schema'
import { createTempRepository } from './helpers/fixtures'

const model = (
  id: string,
  providerName: string,
  extra: Partial<AgentModelConfig> = {},
): AgentModelConfig => ({
  id,
  label: id,
  shortName: id.slice(0, 16),
  description: '',
  provider: 'custom',
  providerName,
  model: id,
  runtime: 'dsh',
  auth: { type: 'cli' },
  command: null,
  apiKey: null,
  enabled: true,
  efforts: ['low', 'medium', 'high'],
  defaultEffort: 'medium',
  ...extra,
})

const models = [
  model('gemini-neon', 'Antigravity', { runtime: 'antigravity' }),
  model('claude-opus', 'Claude', { runtime: 'claude' }),
  model('claude-haiku', 'Claude', { runtime: 'claude' }),
  model('gpt-terra', 'OpenAI', { runtime: 'codex' }),
]

test('an individual quota error counts as running out of credits', () => {
  assert.equal(
    isOutOfCreditsFailure({
      text: '⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 2h20m4s.',
    }),
    true,
  )
})

test('the fallback list is followed in order and skips providers that already ran out', () => {
  const fallbacks = [
    { modelId: 'claude-opus', effort: 'high' },
    { modelId: 'gpt-terra', effort: 'extreme' },
  ]
  assert.deepEqual(
    listedFallbackModel({
      fallbacks,
      models,
      excludeProviders: new Set(['Antigravity']),
    }),
    { model: models[1], effort: 'high' },
  )
  const second = listedFallbackModel({
    fallbacks,
    models,
    excludeProviders: new Set(['Antigravity', 'Claude']),
  })
  assert.equal(second?.model.id, 'gpt-terra')
  assert.equal(second?.effort, 'medium', 'an unsupported effort uses the model default')
  assert.equal(
    listedFallbackModel({
      fallbacks,
      models,
      excludeProviders: new Set(['Antigravity', 'Claude', 'OpenAI']),
    }),
    null,
  )
  // A listed model that cannot run here is skipped.
  assert.equal(
    listedFallbackModel({
      fallbacks,
      models: models.filter((candidate) => candidate.id !== 'claude-opus'),
      excludeProviders: new Set(['Antigravity']),
    })?.model.id,
    'gpt-terra',
  )
})

test('a type with a list never falls back to the cheapest model; one without does', () => {
  const excludeProviders = new Set(['Antigravity'])
  const listed = nextFallback({
    fallbacks: [{ modelId: 'claude-opus', effort: 'low' }],
    models,
    excludeProviders,
    effort: 'medium',
  }).choice
  assert.equal(listed?.model.id, 'claude-opus')
  assert.equal(listed?.effort, 'low')
  assert.equal(listed?.listed, true)
  assert.equal(
    nextFallback({
      fallbacks: [{ modelId: 'claude-opus', effort: 'low' }],
      models,
      excludeProviders: new Set(['Antigravity', 'Claude']),
      effort: 'medium',
    }).choice,
    null,
  )
  const cheapest = nextFallback({
    fallbacks: [],
    models,
    excludeProviders,
    effort: 'high',
  }).choice
  assert.equal(cheapest?.model.id, 'claude-haiku')
  assert.equal(cheapest?.listed, false)
})

test('a model on another runtime is told to continue from the current state', () => {
  const conversation = {
    messages: [
      { id: 'm1', role: 'user', text: 'Draft the posts', createdAt: '' },
      { id: 'm2', role: 'agent', text: 'Drafting', createdAt: '' },
      { id: 'm3', role: 'user', text: 'Add videos', createdAt: '' },
    ],
  } as unknown as AgentConversation
  const message = retryMessage({
    conversation,
    lastUser: conversation.messages[2]!,
    failed: models[0]!,
    next: models[1]!,
    attachments: [],
  })
  assert.match(message, /continue from there instead of redoing finished work/)
  assert.match(message, /Add videos$/)
})

test('normalizing keeps the order, drops missing or repeated models and keeps cleared lists', () => {
  const { typeFallbacks } = normalizeTypeFallbacks({
    models,
    typeFallbacks: {
      'content-agent': [
        { modelId: 'gpt-terra', effort: 'high' },
        { modelId: 'missing', effort: 'high' },
        { modelId: 'gpt-terra', effort: 'low' },
        { modelId: 'claude-opus', effort: 'extreme' },
      ],
      task: [],
    },
  })
  assert.deepEqual(typeFallbacks, {
    'content-agent': [
      { modelId: 'gpt-terra', effort: 'high' },
      { modelId: 'claude-opus', effort: 'medium' },
    ],
    task: [],
  })
})

test('stores an ordered fallback list per agent type and rejects unusable lists', async () => {
  const fixture = await createTempRepository()
  try {
    await importProviderModel({
      root: fixture.root,
      providerName: 'DeepSeek',
      modelId: 'deepseek-flash',
      label: 'DeepSeek-V4.1 Flash',
    })
    await importProviderModel({
      root: fixture.root,
      providerName: 'DeepSeek',
      modelId: 'deepseek-pro',
      label: 'DeepSeek-V4.1 Pro',
    })
    const view = await listAgentModelSettings({ root: fixture.root })
    const ids = view.models.filter((candidate) => candidate.enabled).map((m) => m.id)
    assert.ok(ids.length >= 2, 'the fixture has two enabled models')
    const [first, second] = [ids[0]!, ids[1]!]
    const stored = await setAgentTypeFallbacks({
      root: fixture.root,
      typeId: 'content-agent',
      fallbacks: [
        { modelId: second, effort: 'extreme' },
        { modelId: first, effort: 'medium' },
      ],
    })
    const list = stored.typeFallbacks?.['content-agent'] ?? []
    assert.deepEqual(
      list.map((entry) => entry.modelId),
      [second, first],
    )
    const secondModel = stored.models.find((candidate) => candidate.id === second)
    assert.equal(secondModel?.efforts?.includes(list[0]!.effort), true)

    const reloaded = await listAgentModelSettings({ root: fixture.root })
    assert.deepEqual(reloaded.typeFallbacks?.['content-agent'], list)

    await assert.rejects(
      setAgentTypeFallbacks({
        root: fixture.root,
        typeId: 'content-agent',
        fallbacks: [{ modelId: 'missing-model', effort: 'medium' }],
      }),
      /enabled models/i,
    )
    await assert.rejects(
      setAgentTypeFallbacks({
        root: fixture.root,
        typeId: 'content-agent',
        fallbacks: [
          { modelId: first, effort: 'medium' },
          { modelId: first, effort: 'high' },
        ],
      }),
      /once/i,
    )
    const cleared = await setAgentTypeFallbacks({
      root: fixture.root,
      typeId: 'content-agent',
      fallbacks: [],
    })
    assert.deepEqual(cleared.typeFallbacks?.['content-agent'], [])
  } finally {
    await fixture.cleanup()
  }
})
