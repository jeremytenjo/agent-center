import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  createFeatureAgent,
  listFeatureAgents,
} from '../src/core/agents/featureAgents/featureAgents'
import { resolveFeatureAgentTypeId } from '../src/core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { mutateFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import {
  isStartableAgentType,
  listAgentTypes,
} from '../src/core/agents/agentTypes/agentTypes'
import {
  createAgentType,
  deleteAgentType,
} from '../src/core/agents/agentTypes/agentTypeMutations/agentTypeMutations'
import { FEATURE_AGENT_TYPE_ID } from '../src/schemas/agentType.schema'

import { featureLocalStatePaths } from '../src/core/repositories/stateRepository/featureStateFiles/featureStateFiles'
import { createTempRepository } from './helpers/fixtures'

/** Feature agents are machine-local: they live in the project's app data, not state.json. */
const readStateJson = async (stateFile: string): Promise<any> =>
  JSON.parse(
    await readFile(
      featureLocalStatePaths({ stateFile, featureId: 'sample-feature' }).localFile,
      'utf8',
    ),
  )

const setStoredTypeId = async (props: {
  fixture: Awaited<ReturnType<typeof createTempRepository>>
  agentId: string
  typeId?: string
}): Promise<void> => {
  await mutateFeatureState({
    featureId: props.fixture.featureId,
    stateFile: props.fixture.stateFile,
    mutate: (state) => ({
      state: {
        ...state,
        featureAgents: (state.featureAgents ?? []).map((agent) =>
          agent.id === props.agentId ? { ...agent, typeId: props.typeId } : agent,
        ),
      },
      result: null,
    }),
  })
}

test('feature agents resolve to the built-in Agent Center type without rewriting state', async () => {
  const fixture = await createTempRepository()
  try {
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Planner' },
    })
    const listed = await listFeatureAgents({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(listed.agents[0].typeId, FEATURE_AGENT_TYPE_ID)

    const state = await readStateJson(fixture.stateFile)
    const stored = (state.featureAgents ?? []).find(
      (agent: { id: string }) => agent.id === created.activeAgentId,
    )
    assert.equal('typeId' in stored, false)
    assert.equal(
      resolveFeatureAgentTypeId({ agent: { ...stored, typeId: undefined } }),
      FEATURE_AGENT_TYPE_ID,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('an explicit built-in type id stays readable on a feature agent', async () => {
  const fixture = await createTempRepository()
  try {
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Planner' },
    })
    await setStoredTypeId({
      fixture,
      agentId: created.activeAgentId,
      typeId: FEATURE_AGENT_TYPE_ID,
    })
    const listed = await listFeatureAgents({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(listed.agents[0].typeId, FEATURE_AGENT_TYPE_ID)
    const state = await readStateJson(fixture.stateFile)
    const stored = (state.featureAgents ?? []).find(
      (agent: { id: string }) => agent.id === created.activeAgentId,
    )
    assert.equal(stored.typeId, FEATURE_AGENT_TYPE_ID)
  } finally {
    await fixture.cleanup()
  }
})

test('a custom type id cannot rebind a feature agent away from the built-in type', async () => {
  const fixture = await createTempRepository()
  try {
    const { type } = await createAgentType({
      root: fixture.root,
      input: {
        name: 'Release notes',
        description: 'Writes release notes.',
        systemPrompt: 'You write concise release notes.',
        defaultModelId: 'deepseek-flash',
        defaultEffort: 'high',
      },
    })
    assert.equal(isStartableAgentType({ type }), true)
    const created = await createFeatureAgent({
      root: fixture.root,
      featureId: fixture.featureId,
      input: { name: 'Planner' },
    })
    await setStoredTypeId({ fixture, agentId: created.activeAgentId, typeId: type.id })
    const listed = await listFeatureAgents({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(listed.agents[0].typeId, FEATURE_AGENT_TYPE_ID)
  } finally {
    await fixture.cleanup()
  }
})

test('the built-in type is listed as built-in, requires a feature, and cannot be deleted', async () => {
  const fixture = await createTempRepository()
  try {
    const { types } = await listAgentTypes({ root: fixture.root, includeArchived: true })
    const builtIn = types.find((candidate) => candidate.id === FEATURE_AGENT_TYPE_ID)
    assert.ok(builtIn)
    assert.equal(builtIn.builtIn, true)
    assert.equal(builtIn.requiresFeature, true)
    await assert.rejects(
      deleteAgentType({ root: fixture.root, id: FEATURE_AGENT_TYPE_ID }),
      /cannot be deleted/i,
    )
  } finally {
    await fixture.cleanup()
  }
})
