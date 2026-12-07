import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import {
  createAgentConversation,
  getAgentConversation,
} from '../src/core/agents/agentConversations/agentConversations'
import {
  RELOCATED_CUSTOM_MANAGER_TYPE_ID,
  builtInManagerAgentType,
  createAgentType,
  deleteAgentType,
  isStartableAgentType,
  listAgentTypes,
  updateAgentType,
} from '../src/core/agents/agentTypes/agentTypes'
import {
  buildManagerAgentPrompt,
  managerAgentPhaseOneCapabilities,
} from '../src/core/agents/managerAgentPrompt/managerAgentPrompt'
import { resolveAgentInstructionProfile } from '../src/core/agents/agentProfiles/agentProfiles'
import { isManagerConversation } from '../src/modules/handoffs/core'
import { MANAGER_AGENT_TYPE_ID } from '../src/schemas/agentType.schema'
import { createTempRepository } from './helpers/fixtures'

test('the built-in Manager type is registered, startable, and general', async () => {
  const fixture = await createTempRepository()
  try {
    const { types } = await listAgentTypes({ root: fixture.root })
    const manager = types.find((type) => type.id === MANAGER_AGENT_TYPE_ID)
    assert.ok(manager)
    assert.equal(manager.name, 'Manager')
    assert.equal(manager.description, 'Plan, delegate, coordinate, and review implementations.')
    assert.equal(manager.builtIn, true)
    assert.equal(manager.requiresFeature, false)
    assert.equal(isStartableAgentType({ type: manager }), true)
    assert.equal(resolveAgentInstructionProfile({ type: manager }), 'general')
    // Exactly one Manager type: no subtypes.
    assert.equal(types.filter((type) => /manager/i.test(type.name)).length, 1)
    await assert.rejects(
      updateAgentType({ root: fixture.root, id: MANAGER_AGENT_TYPE_ID, input: { name: 'Boss' } }),
      /built-in Manager type cannot be edited/,
    )
    await assert.rejects(
      deleteAgentType({ root: fixture.root, id: MANAGER_AGENT_TYPE_ID }),
      /cannot be deleted/,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('the Manager prompt never advertises tools Phase 1 does not have', () => {
  const { prompt } = buildManagerAgentPrompt({
    capabilities: managerAgentPhaseOneCapabilities,
  })
  assert.equal(builtInManagerAgentType().systemPrompt, prompt)
  assert.match(prompt, /Manager Agent for this project/)
  assert.match(prompt, /Prefer delegation over directly modifying application code/)
  assert.match(prompt, /Never fabricate implementation results/)
  assert.match(prompt, /does not provide initiative and handoff tools/)
  assert.match(prompt, /automatic dispatch/)
  // Turning every capability on removes the limitation block entirely.
  const enabled = buildManagerAgentPrompt({
    capabilities: { handoffTools: true, automaticDispatch: true, reportRouting: true },
  }).prompt
  assert.doesNotMatch(enabled, /Current capabilities/)
})

test('Manager conversations are independent and snapshot the built-in identity', async () => {
  const fixture = await createTempRepository()
  try {
    const first = await createAgentConversation({
      root: fixture.root,
      input: { typeId: MANAGER_AGENT_TYPE_ID, title: 'Redesign onboarding experience' },
    })
    const second = await createAgentConversation({
      root: fixture.root,
      input: { typeId: MANAGER_AGENT_TYPE_ID, title: 'SEO strategy' },
    })
    assert.notEqual(first.id, second.id)
    assert.equal(first.typeBuiltIn, true)
    assert.equal(first.typeName, 'Manager')
    assert.equal(first.systemPrompt, builtInManagerAgentType().systemPrompt)
    assert.equal(isManagerConversation({ conversation: first }).manager, true)
    assert.equal(isManagerConversation({ conversation: second }).manager, true)

    // Task conversations snapshot the built-in marker too but are not Managers.
    const task = await createAgentConversation({
      root: fixture.root,
      input: { typeId: 'task' },
    })
    assert.equal(isManagerConversation({ conversation: task }).manager, false)

    // A stored snapshot is never rewritten when it is read back.
    const reread = await getAgentConversation({ root: fixture.root, id: first.id })
    assert.equal(reread.systemPrompt, first.systemPrompt)
  } finally {
    await fixture.cleanup()
  }
})

test('a custom type named Manager or using a Manager prompt is not a Manager', async () => {
  const fixture = await createTempRepository()
  try {
    const custom = await createAgentType({
      root: fixture.root,
      input: {
        name: 'Manager',
        systemPrompt: buildManagerAgentPrompt({
          capabilities: managerAgentPhaseOneCapabilities,
        }).prompt,
        defaultModelId: 'deepseek-flash',
        defaultEffort: 'medium',
      },
    })
    assert.equal(custom.type.id, 'manager-2')
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: custom.type.id, title: 'Manager' },
    })
    assert.equal(conversation.typeBuiltIn, undefined)
    assert.equal(isManagerConversation({ conversation }).manager, false)
    // A hand-edited conversation that claims the manager id without the marker is not one either.
    assert.equal(
      isManagerConversation({ conversation: { typeId: MANAGER_AGENT_TYPE_ID } }).manager,
      false,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('a stored custom type that used the manager id is kept under a new id', async () => {
  const fixture = await createTempRepository()
  try {
    const directory = join(fixture.root, '.agent-center')
    await mkdir(directory, { recursive: true })
    await writeFile(
      join(directory, 'agent-types.json'),
      JSON.stringify({
        schemaVersion: 1,
        types: [
          {
            id: 'manager',
            name: 'Team lead',
            description: 'My own manager type.',
            systemPrompt: 'Lead the team.',
            defaultModelId: 'deepseek-flash',
            defaultEffort: 'low',
            builtIn: false,
            requiresFeature: false,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      }),
    )
    const { types } = await listAgentTypes({ root: fixture.root })
    const relocated = types.find((type) => type.id === RELOCATED_CUSTOM_MANAGER_TYPE_ID)
    assert.equal(relocated?.name, 'Team lead')
    assert.equal(relocated?.systemPrompt, 'Lead the team.')
    assert.equal(types.find((type) => type.id === MANAGER_AGENT_TYPE_ID)?.builtIn, true)

    // The next save writes the user's type under its new id instead of dropping it.
    await createAgentType({
      root: fixture.root,
      input: {
        name: 'Reviewer',
        systemPrompt: 'Review.',
        defaultModelId: 'deepseek-flash',
        defaultEffort: 'low',
      },
    })
    const stored = JSON.parse(await readFile(join(directory, 'agent-types.json'), 'utf8'))
    assert.deepEqual(
      stored.types.map((type: { id: string }) => type.id),
      [RELOCATED_CUSTOM_MANAGER_TYPE_ID, 'reviewer'],
    )
  } finally {
    await fixture.cleanup()
  }
})
