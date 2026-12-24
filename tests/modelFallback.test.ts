import assert from 'node:assert/strict'
import test from 'node:test'

import {
  cheapestFallbackModel,
  fallbackEffort,
  isOutOfCreditsFailure,
  modelCostTier,
} from '../src/modules/providers/core/modelFallback/modelFallback'
import type { AgentModelConfig } from '../src/schemas/agentModel.schema'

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
  ...extra,
})

test('recognizes spent credits, quotas and usage limits, not short rate limits', () => {
  for (const text of [
    'Codex usage limit reached. The limit resets at 5:00 PM.',
    'Your credit balance is too low to access the Anthropic API.',
    'You exceeded your current quota, please check your plan and billing details.',
    'Insufficient Balance',
    'insufficient_quota',
    '402 Payment Required',
    'Claude AI usage limit reached|1767225600',
  ])
    assert.equal(isOutOfCreditsFailure({ text }), true, text)
  for (const text of [
    'Rate limit reached for requests. Try again in 2s.',
    'Codex app-server exited.',
    '',
  ])
    assert.equal(isOutOfCreditsFailure({ text }), false, text)
})

test('ranks model families by relative price', () => {
  assert.equal(modelCostTier({ model: model('claude-haiku-5-5', 'Claude') }), 0)
  assert.equal(modelCostTier({ model: model('deepseek-flash', 'DeepSeek') }), 0)
  assert.equal(modelCostTier({ model: model('gemini-3-flash', 'Google') }), 0)
  assert.equal(modelCostTier({ model: model('claude-sonnet-5-5', 'Claude') }), 1)
  assert.equal(modelCostTier({ model: model('gpt-6.1-terra', 'OpenAI') }), 2)
  assert.equal(modelCostTier({ model: model('claude-opus-5-5', 'Claude') }), 3)
  assert.equal(modelCostTier({ model: model('gpt-6-pro', 'OpenAI') }), 3)
})

test('picks the cheapest model of another provider, settings order breaking ties', () => {
  const models = [
    model('gpt-6.1-terra', 'OpenAI'),
    model('gpt-6-mini', 'OpenAI'),
    model('claude-opus-5-5', 'Claude'),
    model('claude-sonnet-5-5', 'Claude'),
    model('claude-haiku-5-5', 'Claude'),
    model('deepseek-flash', 'DeepSeek'),
  ]
  // The spent OpenAI account's cheaper model shares its credits.
  assert.equal(
    cheapestFallbackModel({ models, excludeProviders: new Set(['OpenAI']) })?.id,
    'claude-haiku-5-5',
  )
  assert.equal(
    cheapestFallbackModel({ models, excludeProviders: new Set(['OpenAI', 'Claude']) })
      ?.id,
    'deepseek-flash',
  )
  assert.equal(
    cheapestFallbackModel({
      models: models.map((item) =>
        item.id === 'claude-haiku-5-5' ? { ...item, enabled: false } : item,
      ),
      excludeProviders: new Set(['OpenAI', 'DeepSeek']),
    })?.id,
    'claude-sonnet-5-5',
  )
  assert.equal(
    cheapestFallbackModel({
      models,
      excludeProviders: new Set(['OpenAI', 'Claude', 'DeepSeek']),
    }),
    null,
  )
})

test('keeps the effort the new model supports, else its default', () => {
  const flash = model('deepseek-flash', 'DeepSeek', {
    efforts: ['low', 'high'],
    defaultEffort: 'high',
  })
  assert.equal(fallbackEffort({ model: flash, effort: 'low' }), 'low')
  assert.equal(fallbackEffort({ model: flash, effort: 'medium' }), 'high')
  assert.equal(fallbackEffort({ model: model('x', 'X'), effort: 'medium' }), 'medium')
})
