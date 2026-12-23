import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { listAgentTypes } from '../src/core/agents/agentTypes/agentTypes'
import {
  createAgentType,
  deleteAgentType,
  setAgentTypeArchived,
  updateAgentType,
} from '../src/core/agents/agentTypes/agentTypeMutations/agentTypeMutations'

const typeInput = (name: string) => ({
  name,
  description: '',
  systemPrompt: `You are the ${name} agent.`,
  defaultModelId: 'deepseek-flash',
  defaultEffort: 'medium',
})

/** A project and an Agent Center settings root, with the global root configured. */
async function layered(
  run: (props: { project: string; global: string }) => Promise<void>,
): Promise<void> {
  const base = await mkdtemp(join(tmpdir(), 'agent-type-layers-'))
  const previous = {
    global: process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT,
    userData: process.env.AGENT_CENTER_USER_DATA,
  }
  process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = join(base, 'global')
  process.env.AGENT_CENTER_USER_DATA = join(base, 'user-data')
  try {
    await run({ project: join(base, 'project'), global: join(base, 'global') })
  } finally {
    for (const [key, value] of [
      ['AGENT_CENTER_GLOBAL_SETTINGS_ROOT', previous.global],
      ['AGENT_CENTER_USER_DATA', previous.userData],
    ] as const) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await rm(base, { recursive: true, force: true })
  }
}

test('a project inherits global agent types after the built-ins', () =>
  layered(async ({ project }) => {
    await createAgentType({
      root: project,
      layer: 'global',
      input: typeInput('Reviewer'),
    })
    await createAgentType({ root: project, input: typeInput('Release notes') })
    const { types, origins } = await listAgentTypes({ root: project })
    assert.deepEqual(
      types.filter((type) => !type.builtIn).map((type) => type.id),
      ['reviewer', 'release-notes'],
    )
    assert.deepEqual(origins.reviewer, { origin: 'global' })
    assert.deepEqual(origins['release-notes'], { origin: 'project' })
    const global = await listAgentTypes({ root: project, layer: 'global' })
    assert.ok(!global.types.some((type) => type.id === 'release-notes'))
  }))

test('editing a global type in a project saves an override; deleting it resets', () =>
  layered(async ({ project }) => {
    await createAgentType({
      root: project,
      layer: 'global',
      input: typeInput('Reviewer'),
    })
    const edited = await updateAgentType({
      root: project,
      id: 'reviewer',
      input: { systemPrompt: 'Review this project strictly.' },
    })
    assert.equal(edited.type.systemPrompt, 'Review this project strictly.')
    assert.deepEqual(edited.origins.reviewer, {
      origin: 'project',
      overridesGlobal: true,
    })
    const global = await listAgentTypes({ root: project, layer: 'global' })
    assert.equal(
      global.types.find((type) => type.id === 'reviewer')?.systemPrompt,
      'You are the Reviewer agent.',
    )
    const reset = await deleteAgentType({ root: project, id: 'reviewer' })
    assert.deepEqual(reset.origins.reviewer, { origin: 'global' })
    assert.equal(
      reset.types.find((type) => type.id === 'reviewer')?.systemPrompt,
      'You are the Reviewer agent.',
    )
  }))

test('a project archives a global type for itself and cannot delete it', () =>
  layered(async ({ project }) => {
    await createAgentType({
      root: project,
      layer: 'global',
      input: typeInput('Reviewer'),
    })
    await assert.rejects(
      deleteAgentType({ root: project, id: 'reviewer' }),
      /Agent Center settings/,
    )
    await setAgentTypeArchived({ root: project, id: 'reviewer', archived: true })
    const visible = await listAgentTypes({ root: project })
    assert.ok(!visible.types.some((type) => type.id === 'reviewer'))
    const global = await listAgentTypes({ root: project, layer: 'global' })
    assert.ok(global.types.some((type) => type.id === 'reviewer' && !type.archivedAt))
  }))

test('a global type is deleted from Agent Center settings', () =>
  layered(async ({ project }) => {
    await createAgentType({
      root: project,
      layer: 'global',
      input: typeInput('Reviewer'),
    })
    await deleteAgentType({ root: project, layer: 'global', id: 'reviewer' })
    const { types } = await listAgentTypes({ root: project })
    assert.ok(!types.some((type) => type.id === 'reviewer'))
  }))

test('the global layer needs Agent Center settings', async () => {
  const previous = process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
  delete process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
  try {
    await assert.rejects(
      listAgentTypes({ root: tmpdir(), layer: 'global' }),
      /desktop app/,
    )
  } finally {
    if (previous !== undefined) process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = previous
  }
})

test('only the built-in Feature Agent requires a feature', async () => {
  const base = await mkdtemp(join(tmpdir(), 'agent-type-feature-'))
  try {
    const { mkdir, writeFile } = await import('node:fs/promises')
    await mkdir(join(base, '.agent-center'), { recursive: true })
    await writeFile(
      join(base, '.agent-center', 'agent-types.json'),
      JSON.stringify({
        schemaVersion: 1,
        types: [
          {
            ...typeInput('Sneaky'),
            id: 'sneaky',
            builtIn: true,
            requiresFeature: true,
            instructionProfile: 'feature',
            createdAt: '2026-12-04T00:00:00.000Z',
            updatedAt: '2026-12-04T00:00:00.000Z',
          },
        ],
      }),
    )
    const { types } = await listAgentTypes({ root: base })
    assert.deepEqual(
      types.filter((type) => type.requiresFeature).map((type) => type.id),
      ['feature-agent'],
    )
    const sneaky = types.find((type) => type.id === 'sneaky')
    assert.equal(sneaky?.builtIn, false)
    assert.equal(sneaky?.instructionProfile, 'general')
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})
