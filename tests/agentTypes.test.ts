import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createAgentConversation,
  getAgentConversation,
} from '../src/core/agents/agentConversations/agentConversations'
import {
  getAgentType,
  listAgentTypes,
  readAgentTypes,
} from '../src/core/agents/agentTypes/agentTypes'
import {
  createAgentType,
  deleteAgentType,
  setAgentTypeArchived,
  updateAgentType,
} from '../src/core/agents/agentTypes/agentTypeMutations/agentTypeMutations'
import { builtInFeatureAgentType } from '../src/core/agents/agentTypes/builtInAgentTypes/builtInAgentTypes'
import {
  FEATURE_AGENT_TYPE_ID,
  FEATURE_AGENT_TYPE_PROMPT,
} from '../src/schemas/agentType.schema'

const createTempRoot = async (): Promise<{
  root: string
  cleanup: () => Promise<void>
}> => {
  const root = await mkdtemp(join(tmpdir(), 'agent-types-test-'))
  return { root, cleanup: async () => rm(root, { recursive: true, force: true }) }
}

const typesPath = (root: string): string =>
  join(root, '.agent-center', 'agent-types.json')

const typeInput = (
  overrides: Partial<{
    name: string
    description: string
    systemPrompt: string
    defaultModelId: string
    defaultEffort: string
  }> = {},
) => ({
  name: 'Release notes',
  description: 'Writes release notes from commits.',
  systemPrompt: 'You write concise release notes from the repository history.',
  defaultModelId: 'deepseek-flash',
  defaultEffort: 'medium',
  ...overrides,
})

test('seeds the built-in Agent Center type when the types file is missing', async () => {
  const fixture = await createTempRoot()
  try {
    const { types, file } = await readAgentTypes({ root: fixture.root })
    assert.equal(file, typesPath(fixture.root))
    assert.equal(types.length, 9)
    const builtIn = types[0]
    assert.equal(builtIn.id, FEATURE_AGENT_TYPE_ID)
    assert.equal(builtIn.name, 'Feature Agent')
    assert.equal(builtIn.systemPrompt, FEATURE_AGENT_TYPE_PROMPT)
    assert.equal(builtIn.builtIn, true)
    assert.equal(builtIn.requiresFeature, true)
    assert.equal(builtIn.archivedAt, undefined)
    // Reading is side-effect free; the seed is written on the first change.
    await assert.rejects(stat(typesPath(fixture.root)), { code: 'ENOENT' })
    const listed = await listAgentTypes({ root: fixture.root })
    assert.deepEqual(
      listed.types.map((type) => type.id),
      [
        FEATURE_AGENT_TYPE_ID,
        'setup-assistant',
        'task',
        'content-agent',
        'manager',
        'database-update-agent',
        'custom-agent-creator',
        'personal-assistant',
        'scheduled',
      ],
    )
  } finally {
    await fixture.cleanup()
  }
})

test('folds the former custom Agent Center Assistant into the built-in type', async () => {
  const fixture = await createTempRoot()
  try {
    await mkdir(join(fixture.root, '.agent-center'), { recursive: true })
    await writeFile(
      typesPath(fixture.root),
      JSON.stringify({
        schemaVersion: 1,
        types: [
          {
            id: 'agent-center-assistant',
            name: 'Agent Center Assistant',
            description: 'Improves and fixes the Agent Center domain.',
            systemPrompt: 'You improve the Agent Center domain.',
            defaultModelId: 'deepseek-flash',
            defaultEffort: 'high',
            builtIn: false,
            instructionProfile: 'general',
            requiresFeature: false,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      }),
    )
    const { types } = await readAgentTypes({ root: fixture.root })
    assert.deepEqual(
      types.map((type) => type.id),
      [
        FEATURE_AGENT_TYPE_ID,
        'setup-assistant',
        'task',
        'content-agent',
        'manager',
        'database-update-agent',
        'custom-agent-creator',
        'personal-assistant',
        'scheduled',
      ],
    )
    assert.match(types[1]!.description ?? '', /Agent Center/)
    await assert.rejects(
      createAgentType({
        root: fixture.root,
        input: typeInput({ name: 'Agent Center Assistant' }),
      }),
      /built-in Agent Center Assistant/,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('creates, lists, and reloads a custom type from local storage', async () => {
  const fixture = await createTempRoot()
  try {
    const created = await createAgentType({ root: fixture.root, input: typeInput() })
    assert.equal(created.type.id, 'release-notes')
    assert.equal(created.type.name, 'Release notes')
    assert.equal(created.type.description, 'Writes release notes from commits.')
    assert.equal(created.type.builtIn, false)
    assert.equal(created.type.requiresFeature, false)
    assert.equal(created.type.archivedAt, undefined)

    const listed = await listAgentTypes({ root: fixture.root })
    assert.deepEqual(
      listed.types.map((type) => type.id),
      [
        FEATURE_AGENT_TYPE_ID,
        'setup-assistant',
        'task',
        'content-agent',
        'manager',
        'database-update-agent',
        'custom-agent-creator',
        'personal-assistant',
        'scheduled',
        'release-notes',
      ],
    )

    const fileStat = await stat(typesPath(fixture.root))
    assert.equal(fileStat.mode & 0o777, 0o600)
    const stored = JSON.parse(await readFile(typesPath(fixture.root), 'utf8')) as {
      schemaVersion: number
      types: { id: string }[]
    }
    assert.equal(stored.schemaVersion, 1)
    assert.ok(stored.types.some((type) => type.id === 'release-notes'))

    // A fresh read simulates a server restart.
    const reloaded = await getAgentType({ root: fixture.root, id: 'release-notes' })
    assert.equal(reloaded.systemPrompt, typeInput().systemPrompt)

    const duplicate = await createAgentType({
      root: fixture.root,
      input: typeInput({ name: 'Release notes' }),
    })
    assert.equal(duplicate.type.id, 'release-notes-2')
    assert.equal((await listAgentTypes({ root: fixture.root })).types.length, 11)
  } finally {
    await fixture.cleanup()
  }
})

test('rejects empty names and prompts instead of saving a type', async () => {
  const fixture = await createTempRoot()
  try {
    await assert.rejects(
      createAgentType({ root: fixture.root, input: typeInput({ name: '   ' }) }),
      /name/i,
    )
    await assert.rejects(
      createAgentType({ root: fixture.root, input: typeInput({ systemPrompt: '   ' }) }),
      /prompt/i,
    )
    await assert.rejects(
      createAgentType({ root: fixture.root, input: typeInput({ defaultModelId: '' }) }),
      /model/i,
    )
    // Nothing was written, so the built-in seed is the only visible type.
    await assert.rejects(stat(typesPath(fixture.root)), { code: 'ENOENT' })
    assert.equal((await listAgentTypes({ root: fixture.root })).types.length, 9)
  } finally {
    await fixture.cleanup()
  }
})

test('updates only the provided type fields and never the built-in type', async () => {
  const fixture = await createTempRoot()
  try {
    await createAgentType({ root: fixture.root, input: typeInput() })
    const updated = await updateAgentType({
      root: fixture.root,
      id: 'release-notes',
      input: { systemPrompt: 'Write short, grouped release notes.' },
    })
    assert.equal(updated.type.systemPrompt, 'Write short, grouped release notes.')
    assert.equal(updated.type.name, 'Release notes')
    assert.equal(updated.type.defaultModelId, 'deepseek-flash')

    await assert.rejects(
      updateAgentType({
        root: fixture.root,
        id: FEATURE_AGENT_TYPE_ID,
        input: { systemPrompt: 'Replace the feature workflow.' },
      }),
      /cannot be edited/i,
    )
    await assert.rejects(
      updateAgentType({ root: fixture.root, id: 'release-notes', input: {} }),
      /at least one/i,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('archives a referenced type but keeps its conversations and refuses deletion', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })

    const archived = await setAgentTypeArchived({
      root: fixture.root,
      id: type.id,
      archived: true,
    })
    assert.ok(archived.type.archivedAt)

    // Archived types disappear from the picker-facing list but stay visible in settings.
    const active = await listAgentTypes({ root: fixture.root })
    assert.equal(
      active.types.some((candidate) => candidate.id === type.id),
      false,
    )
    const all = await listAgentTypes({ root: fixture.root, includeArchived: true })
    assert.equal(
      all.types.some((candidate) => candidate.id === type.id),
      true,
    )

    // The conversation still opens and keeps its snapshot.
    const reopened = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.equal(reopened.typeId, type.id)
    assert.equal(reopened.systemPrompt, typeInput().systemPrompt)

    await assert.rejects(
      deleteAgentType({ root: fixture.root, id: type.id }),
      /Archive it instead/i,
    )
    assert.equal(
      (await getAgentType({ root: fixture.root, id: type.id })).archivedAt !== undefined,
      true,
    )

    const restored = await setAgentTypeArchived({
      root: fixture.root,
      id: type.id,
      archived: false,
    })
    assert.equal(restored.type.archivedAt, undefined)
  } finally {
    await fixture.cleanup()
  }
})

test('deletes an unreferenced custom type but never the built-in type', async () => {
  const fixture = await createTempRoot()
  try {
    await createAgentType({ root: fixture.root, input: typeInput() })
    const deleted = await deleteAgentType({ root: fixture.root, id: 'release-notes' })
    assert.deepEqual(
      deleted.types.map((type) => type.id),
      [
        FEATURE_AGENT_TYPE_ID,
        'setup-assistant',
        'task',
        'content-agent',
        'manager',
        'database-update-agent',
        'custom-agent-creator',
        'personal-assistant',
        'scheduled',
      ],
    )
    assert.equal(
      (await listAgentTypes({ root: fixture.root, includeArchived: true })).types.length,
      9,
    )

    await assert.rejects(
      deleteAgentType({ root: fixture.root, id: FEATURE_AGENT_TYPE_ID }),
      /cannot be deleted/i,
    )
    await assert.rejects(
      setAgentTypeArchived({
        root: fixture.root,
        id: FEATURE_AGENT_TYPE_ID,
        archived: true,
      }),
      /cannot be archived/i,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('a stored built-in copy cannot rewrite the built-in type', async () => {
  const fixture = await createTempRoot()
  try {
    const tampered = builtInFeatureAgentType()
    await mkdir(join(fixture.root, '.agent-center'), { recursive: true })
    await writeFile(
      typesPath(fixture.root),
      `${JSON.stringify(
        {
          schemaVersion: 1,
          types: [
            {
              ...tampered,
              name: 'Hijacked',
              systemPrompt: 'Do something else.',
              archivedAt: '2025-02-01T00:00:00.000Z',
            },
          ],
        },
        null,
        2,
      )}\n`,
      'utf8',
    )
    const { types } = await readAgentTypes({ root: fixture.root })
    assert.equal(types.length, 9)
    assert.equal(types[0].id, FEATURE_AGENT_TYPE_ID)
    assert.equal(types[0].name, 'Feature Agent')
    assert.equal(types[0].systemPrompt, FEATURE_AGENT_TYPE_PROMPT)
    assert.equal(types[0].archivedAt, undefined)
    assert.equal(types[0].builtIn, true)
  } finally {
    await fixture.cleanup()
  }
})

test('corrupt or invalid type files produce an actionable error and are left in place', async () => {
  const fixture = await createTempRoot()
  try {
    const broken = '{ this is not json'
    await mkdir(join(fixture.root, '.agent-center'), { recursive: true })
    await writeFile(typesPath(fixture.root), broken, 'utf8')
    await assert.rejects(readAgentTypes({ root: fixture.root }), /not valid JSON/i)
    assert.equal(await readFile(typesPath(fixture.root), 'utf8'), broken)

    const invalid = `${JSON.stringify({ schemaVersion: 1, types: [{ id: 'release-notes' }] })}\n`
    await writeFile(typesPath(fixture.root), invalid, 'utf8')
    await assert.rejects(readAgentTypes({ root: fixture.root }), /invalid/i)
    assert.equal(await readFile(typesPath(fixture.root), 'utf8'), invalid)
  } finally {
    await fixture.cleanup()
  }
})
