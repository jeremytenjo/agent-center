import assert from 'node:assert/strict'
import test from 'node:test'

import {
  resolveAgentInstructionProfile,
  TASK_AGENT_BASE,
  taskAgentBoundary,
} from '../src/core/agents/agentProfiles/agentProfiles'
import { listAgentTypes } from '../src/core/agents/agentTypes/agentTypes'
import { builtInTaskAgentType } from '../src/core/agents/agentTypes/builtInAgentTypes/builtInAgentTypes'
import { isStartableAgentType } from '../src/core/agents/agentTypes/agentTypes'
import { createTempRepository } from './helpers/fixtures'

test('the built-in Task type is startable without a feature and owns the task profile', async () => {
  const task = builtInTaskAgentType()
  assert.equal(task.id, 'task')
  assert.equal(task.builtIn, true)
  assert.equal(task.requiresFeature, false)
  assert.equal(isStartableAgentType({ type: task }), true)
  assert.equal(resolveAgentInstructionProfile({ type: task }), 'task')
  const fixture = await createTempRepository()
  try {
    const listed = await listAgentTypes({ root: fixture.root })
    const ids = listed.types
      .filter((type) => type.builtIn)
      .map((type) => type.id)
      .sort()
    assert.deepEqual(ids, [
      'content-agent',
      'custom-agent-creator',
      'database-update-agent',
      'feature-agent',
      'manager',
      'personal-assistant',
      'setup-assistant',
      'task',
    ])
    assert.match(TASK_AGENT_BASE, /one scoped task/)
    assert.match(taskAgentBoundary({ featuresPath: 'features' }), /features\/\*\*/)
  } finally {
    await fixture.cleanup()
  }
})

test('a custom type cannot resolve the task profile', () => {
  assert.equal(
    resolveAgentInstructionProfile({
      type: {
        id: 'custom',
        builtIn: false,
        requiresFeature: false,
        instructionProfile: 'task',
      },
    }),
    'general',
  )
})

// Regression coverage: built-in type counts and id lists include Task.
