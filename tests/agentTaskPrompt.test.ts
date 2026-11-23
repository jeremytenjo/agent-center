import assert from 'node:assert/strict'
import test from 'node:test'

import { buildAgentPrompt } from '../src/core/agents/agentPrompt/buildAgentPrompt'
import {
  generalAgentExclusion,
  TASK_AGENT_BASE,
  taskAgentBoundary,
} from '../src/core/agents/agentProfiles/agentProfiles'

test('a task conversation gets task instructions and the feature boundary', () => {
  const prompt = buildAgentPrompt({
    profile: 'task',
    typeName: 'Task',
    typePrompt: 'Fix the failing test.',
    featuresPath: 'features',
  })
  assert.ok(prompt.includes(TASK_AGENT_BASE))
  assert.ok(prompt.includes(taskAgentBoundary({ featuresPath: 'features' })))
  assert.ok(!prompt.includes(generalAgentExclusion({ featuresPath: 'features' })))
  assert.match(prompt, /not a Feature Manager agent/)
})

test('a general conversation keeps the general instructions only', () => {
  const prompt = buildAgentPrompt({
    profile: 'general',
    typeName: 'Release notes',
    typePrompt: 'Write release notes.',
    featuresPath: 'features',
  })
  assert.ok(prompt.includes(generalAgentExclusion({ featuresPath: 'features' })))
  assert.ok(!prompt.includes(TASK_AGENT_BASE))
  assert.ok(!prompt.includes(taskAgentBoundary({ featuresPath: 'features' })))
})
