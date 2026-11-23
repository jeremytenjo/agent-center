import assert from 'node:assert/strict'
import test from 'node:test'

import {
  generalAgentExclusion,
  resolveAgentInstructionProfile,
} from '../src/core/agents/agentProfiles/agentProfiles'
import {
  builtInFeatureManagerAgentType,
  createAgentType,
  listAgentTypes,
} from '../src/core/agents/agentTypes/agentTypes'
import { createTempRepository } from './helpers/fixtures'

test('only the built-in Feature Manager type resolves the feature profile', async () => {
  const builtIn = builtInFeatureManagerAgentType()
  assert.equal(builtIn.instructionProfile, 'feature')
  assert.equal(resolveAgentInstructionProfile({ type: builtIn }), 'feature')
  assert.equal(
    resolveAgentInstructionProfile({ type: { builtIn: false, requiresFeature: false } }),
    'general',
  )
  assert.equal(
    resolveAgentInstructionProfile({ type: { builtIn: false, requiresFeature: true } }),
    'general',
  )
  assert.equal(
    resolveAgentInstructionProfile({
      type: { builtIn: false, requiresFeature: false, instructionProfile: 'feature' },
    }),
    'general',
  )
})

test('custom types default to the general profile and carry the exclusion', async () => {
  const fixture = await createTempRepository()
  try {
    const created = await createAgentType({
      root: fixture.root,
      input: {
        name: 'Release notes',
        systemPrompt: 'Write release notes.',
        defaultModelId: 'gpt-6.1-terra',
        defaultEffort: 'medium',
      },
    })
    assert.equal(created.type.instructionProfile, 'general')
    assert.equal(resolveAgentInstructionProfile({ type: created.type }), 'general')
    const listed = await listAgentTypes({ root: fixture.root })
    assert.equal(
      listed.types.find((type) => type.id === created.type.id)?.instructionProfile,
      'general',
    )
    assert.match(
      generalAgentExclusion({ featuresPath: 'features' }),
      /not a Feature Manager agent/,
    )
    assert.match(generalAgentExclusion({ featuresPath: 'features' }), /features\/\*\*/)
  } finally {
    await fixture.cleanup()
  }
})
