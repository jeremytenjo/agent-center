import assert from 'node:assert/strict'
import test from 'node:test'

import { listAgentTypes } from '../src/core/agents/agentTypes/agentTypes'
import {
  CONTENT_AGENT_TYPE_ID,
  LEGACY_CONTENT_AGENT_TYPE_ID,
  agentConversationSchema,
  migrateAgentTypeId,
  migrateAgentTypeKeys,
} from '../src/schemas/agentType.schema'
import { createTempRepository } from './helpers/fixtures'

test('the legacy Content Creator id migrates to content-agent', () => {
  assert.equal(CONTENT_AGENT_TYPE_ID, 'content-agent')
  assert.equal(migrateAgentTypeId(LEGACY_CONTENT_AGENT_TYPE_ID), 'content-agent')
  assert.equal(migrateAgentTypeId('agent-center'), 'feature-agent')
})

test('type-keyed settings move both legacy keys and keep current ones', () => {
  const value = { modelId: 'a', effort: 'low' }
  const current = { modelId: 'b', effort: 'high' }
  assert.deepEqual(
    migrateAgentTypeKeys({
      'content-creator': value,
      'agent-center': value,
      'feature-agent': current,
    }),
    { 'content-agent': value, 'feature-agent': current },
  )
})

test('a stored Content Creator conversation keeps its snapshot name and reads the new id', () => {
  const conversation = agentConversationSchema.parse({
    schemaVersion: 1,
    id: 'conversation-one',
    typeId: 'content-creator',
    typeName: 'Content Creator',
    typeBuiltIn: true,
    systemPrompt: 'Prompt',
    modelId: 'model',
    effort: 'medium',
    messages: [],
    createdAt: '2026-12-04T00:00:00.000Z',
    updatedAt: '2026-12-04T00:00:00.000Z',
  })
  assert.equal(conversation.typeId, 'content-agent')
  assert.equal(conversation.typeName, 'Content Creator')
})

test('the built-in Content Agent replaces Content Creator in the type list', async () => {
  const fixture = await createTempRepository()
  try {
    const { types } = await listAgentTypes({ root: fixture.root })
    const content = types.find((type) => type.id === CONTENT_AGENT_TYPE_ID)
    assert.equal(content?.name, 'Content Agent')
    assert.equal(content?.builtIn, true)
    assert.equal(
      types.some((type) => type.id === LEGACY_CONTENT_AGENT_TYPE_ID),
      false,
    )
  } finally {
    await fixture.cleanup()
  }
})
