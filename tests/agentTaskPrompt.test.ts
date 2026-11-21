import assert from 'node:assert/strict'
import test from 'node:test'

import { buildAgentPrompt } from '../src/core/agents/agentPrompt/buildAgentPrompt'
import {
  GENERAL_AGENT_EXCLUSION,
  TASK_AGENT_BASE,
  TASK_AGENT_BOUNDARY,
} from '../src/core/agents/agentProfiles/agentProfiles'

test('a task conversation gets task instructions and the feature boundary', () => {
  const prompt = buildAgentPrompt({
    profile: 'task',
    typeName: 'Task',
    typePrompt: 'Fix the failing test.',
  })
  assert.ok(prompt.includes(TASK_AGENT_BASE))
  assert.ok(prompt.includes(TASK_AGENT_BOUNDARY))
  assert.ok(!prompt.includes(GENERAL_AGENT_EXCLUSION))
  assert.match(prompt, /not a Feature Manager agent/)
})

test('a general conversation keeps the general instructions only', () => {
  const prompt = buildAgentPrompt({
    profile: 'general',
    typeName: 'Release notes',
    typePrompt: 'Write release notes.',
  })
  assert.ok(prompt.includes(GENERAL_AGENT_EXCLUSION))
  assert.ok(!prompt.includes(TASK_AGENT_BASE))
  assert.ok(!prompt.includes(TASK_AGENT_BOUNDARY))
})
