import assert from 'node:assert/strict'
import test from 'node:test'

import { agentTypeStartModel } from '../src/modules/providers/core/agentTypeStartModel/agentTypeStartModel'
import { builtInAgentTypes } from '../src/core/agents/agentTypes/builtInAgentTypes/builtInAgentTypes'
import { SCHEDULED_AGENT_TYPE_ID } from '../src/modules/scheduledAgents/core/scheduledAgentType/scheduledAgentType'
import { CUSTOM_AGENT_CREATOR_TYPE_ID } from '../src/schemas/agentType.schema'

const models = [
  { id: 'gpt-6.1-terra', enabled: true, efforts: ['low', 'medium', 'high'] },
  { id: 'claude-haiku-5-5', enabled: true, efforts: ['low', 'medium', 'high'] },
]

const settings = (props: {
  enabled?: boolean
  typeDefaults?: Record<string, { modelId?: string; effort?: string }>
}) => ({
  models: models.map((model) =>
    model.id === 'claude-haiku-5-5'
      ? { ...model, enabled: props.enabled ?? true }
      : model,
  ),
  defaultModelId: 'gpt-6.1-terra',
  defaultEffort: 'high',
  typeDefaults: props.typeDefaults ?? {},
})

const creator = {
  id: CUSTOM_AGENT_CREATOR_TYPE_ID,
  builtIn: true,
  defaultModelId: 'claude-haiku-5-5',
  defaultEffort: 'medium',
}

test('the Custom Agent Creator starts on the Haiku model it ships with', () => {
  assert.deepEqual(agentTypeStartModel({ settings: settings({}), type: creator }).start, {
    modelId: 'claude-haiku-5-5',
    effort: 'medium',
  })
})

test('other built-ins keep starting on the default model from settings', () => {
  const task = {
    id: 'task',
    builtIn: true,
    defaultModelId: 'claude-haiku-5-5',
    defaultEffort: 'low',
  }
  assert.deepEqual(agentTypeStartModel({ settings: settings({}), type: task }).start, {
    modelId: 'gpt-6.1-terra',
    effort: 'high',
  })
})

test('a per-type setting overrides the shipped model, and an unconnected one falls back', () => {
  const overridden = settings({
    typeDefaults: {
      [CUSTOM_AGENT_CREATOR_TYPE_ID]: { modelId: 'gpt-6.1-terra', effort: 'low' },
    },
  })
  assert.deepEqual(agentTypeStartModel({ settings: overridden, type: creator }).start, {
    modelId: 'gpt-6.1-terra',
    effort: 'low',
  })
  assert.deepEqual(
    agentTypeStartModel({ settings: settings({ enabled: false }), type: creator }).start,
    { modelId: 'gpt-6.1-terra', effort: 'high' },
  )
})

test('Scheduled agents start on Claude Haiku 5.5 at low effort', () => {
  const scheduled = builtInAgentTypes().find(
    (type) => type.id === SCHEDULED_AGENT_TYPE_ID,
  )
  assert.ok(scheduled)
  assert.deepEqual(
    agentTypeStartModel({ settings: settings({}), type: scheduled }).start,
    {
      modelId: 'claude-haiku-5-5',
      effort: 'low',
    },
  )
})
