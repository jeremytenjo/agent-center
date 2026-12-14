import assert from 'node:assert/strict'
import test from 'node:test'

import {
  agentTypeCommandLabel,
  buildAgentTypeCommands,
} from '../src/components/CommandBar/utils/buildAgentTypeCommands/buildAgentTypeCommands'
import { FEATURE_AGENT_TYPE_ID, type AgentType } from '../src/schemas/agentType.schema'

const makeType = (
  props: Partial<AgentType> & { id: string; name: string },
): AgentType => ({
  id: props.id,
  name: props.name,
  description: props.description ?? '',
  systemPrompt: props.systemPrompt ?? 'Test prompt',
  defaultModelId: props.defaultModelId ?? 'gpt-6.1-terra',
  defaultEffort: props.defaultEffort ?? 'medium',
  builtIn: props.builtIn ?? false,
  instructionProfile: props.instructionProfile ?? 'general',
  requiresFeature: props.requiresFeature ?? false,
  createdAt: props.createdAt ?? '2025-01-01T00:00:00.000Z',
  updatedAt: props.updatedAt ?? '2025-01-01T00:00:00.000Z',
  archivedAt: props.archivedAt,
})

test('formats command labels without duplicating Agent or Assistant suffixes', () => {
  assert.equal(agentTypeCommandLabel({ name: 'Task' }).label, 'New Task Agent')
  assert.equal(
    agentTypeCommandLabel({ name: 'Feature Agent' }).label,
    'New Feature Agent',
  )
  assert.equal(
    agentTypeCommandLabel({ name: 'Agent Center Assistant' }).label,
    'New Agent Center Assistant',
  )
  assert.equal(
    agentTypeCommandLabel({ name: 'Content Agent' }).label,
    'New Content Agent',
  )
  assert.equal(
    agentTypeCommandLabel({ name: 'code reviewer' }).label,
    'New Code Reviewer Agent',
  )
  assert.equal(agentTypeCommandLabel({ name: 'QA Agent' }).label, 'New QA Agent')
})

test('orders Task and Feature Agent first, includes custom types, and skips archived types', () => {
  const { commands } = buildAgentTypeCommands({
    types: [
      makeType({
        id: FEATURE_AGENT_TYPE_ID,
        name: 'Feature Agent',
        builtIn: true,
        requiresFeature: true,
      }),
      makeType({ id: 'setup-assistant', name: 'Agent Center Assistant', builtIn: true }),
      makeType({ id: 'task', name: 'Task', builtIn: true }),
      makeType({ id: 'content-agent', name: 'Content Agent', builtIn: true }),
      makeType({ id: 'bug-triage', name: 'Bug triage' }),
      makeType({
        id: 'old-agent',
        name: 'Old Agent',
        archivedAt: '2025-02-01T00:00:00.000Z',
      }),
    ],
  })

  assert.deepEqual(
    commands.map((command) => ({
      id: command.id,
      label: command.label,
      isFeatureAgent: command.isFeatureAgent,
    })),
    [
      { id: 'new-agent-task', label: 'New Task Agent', isFeatureAgent: false },
      { id: 'new-feature', label: 'New Feature Agent', isFeatureAgent: true },
      {
        id: 'new-agent-setup-assistant',
        label: 'New Agent Center Assistant',
        isFeatureAgent: false,
      },
      {
        id: 'new-agent-content-agent',
        label: 'New Content Agent',
        isFeatureAgent: false,
      },
      {
        id: 'new-agent-bug-triage',
        label: 'New Bug Triage Agent',
        isFeatureAgent: false,
      },
    ],
  )
})

test('keeps New Feature Agent available before agent types finish loading', () => {
  const { commands } = buildAgentTypeCommands({ types: [] })
  assert.deepEqual(
    commands.map((command) => ({
      id: command.id,
      label: command.label,
      isFeatureAgent: command.isFeatureAgent,
    })),
    [{ id: 'new-feature', label: 'New Feature Agent', isFeatureAgent: true }],
  )
})
