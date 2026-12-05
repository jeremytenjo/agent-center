import assert from 'node:assert/strict'
import test from 'node:test'

import { agentModelSettingsSchema } from '../src/schemas/agentModel.schema'
import {
  FEATURE_AGENT_TYPE_ID,
  LEGACY_FEATURE_AGENT_TYPE_ID,
  migrateAgentTypeId,
  migrateAgentTypeKeys,
} from '../src/schemas/agentType.schema'
import { featureAgentSchema } from '../src/schemas/state.schema'

test('the legacy Feature Agent id migrates to feature-agent', () => {
  assert.equal(FEATURE_AGENT_TYPE_ID, 'feature-agent')
  assert.equal(migrateAgentTypeId(LEGACY_FEATURE_AGENT_TYPE_ID), 'feature-agent')
  assert.equal(migrateAgentTypeId('task'), 'task')
})

test('type-keyed settings move the legacy key and keep a current one', () => {
  const value = { modelId: 'a', effort: 'low' }
  assert.deepEqual(migrateAgentTypeKeys({ 'agent-center': value, task: value }), {
    'feature-agent': value,
    task: value,
  })
  const current = { modelId: 'b', effort: 'high' }
  assert.deepEqual(
    migrateAgentTypeKeys({ 'agent-center': value, 'feature-agent': current }),
    { 'feature-agent': current },
  )
})

test('stored feature agents read the legacy type id as feature-agent', () => {
  const agent = featureAgentSchema.parse({
    id: 'agent-one',
    name: 'One',
    modelId: 'model',
    typeId: 'agent-center',
    createdAt: '2026-12-04T00:00:00.000Z',
  })
  assert.equal(agent.typeId, 'feature-agent')
})

test('model settings read a legacy type default under feature-agent', () => {
  const shape = agentModelSettingsSchema.shape.typeDefaults
  const parsed = shape.parse({ 'agent-center': { modelId: 'm', effort: 'low' } })
  assert.deepEqual(Object.keys(parsed), ['feature-agent'])
})
