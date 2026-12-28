import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createAgentConversation,
  getAgentConversation,
  listAgentConversations,
  deleteAgentConversation,
  updateAgentConversation,
  updateAgentConversationInbox,
  updateAgentConversationRuntime,
} from '../src/core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { groupAgentConversationsByType } from '../src/core/agents/agentConversations/agentConversationGroups/agentConversationGroups'
import { recordQuestionAnswers } from '../src/core/agents/questionAnswers/questionAnswers'
import { listAgentTypes } from '../src/core/agents/agentTypes/agentTypes'
import {
  createAgentType,
  setAgentTypeArchived,
  updateAgentType,
} from '../src/core/agents/agentTypes/agentTypeMutations/agentTypeMutations'
import {
  importProviderModel,
  setAgentTypeDefault,
} from '../src/core/agents/agentModelSettings/agentModelSettings'
import {
  CUSTOM_AGENT_CREATOR_TYPE_ID,
  DATABASE_UPDATE_AGENT_TYPE_ID,
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  FEATURE_AGENT_TYPE_ID,
} from '../src/schemas/agentType.schema'

const createTempRoot = async (): Promise<{
  root: string
  cleanup: () => Promise<void>
}> => {
  const root = await mkdtemp(join(tmpdir(), 'agent-conversations-test-'))
  return { root, cleanup: async () => rm(root, { recursive: true, force: true }) }
}

const conversationsDirectory = (root: string): string =>
  join(projectDataDirectory({ root: root }), 'conversations')
const conversationPath = (root: string, id: string): string =>
  join(conversationsDirectory(root), `${id}.json`)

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
  systemPrompt: 'You write concise release notes.',
  defaultModelId: 'deepseek-flash',
  defaultEffort: 'medium',
  ...overrides,
})

test('reads conversations written by a newer build without rejecting new fields', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id, title: 'Forward compatible' },
    })
    const file = conversationPath(fixture.root, conversation.id)
    const stored = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown> & {
      messages: { id: string; role: string; text: string; createdAt: string }[]
    }
    stored.futureConversationField = { enabled: true }
    stored.messages = [
      {
        id: 'm1',
        role: 'agent',
        text: 'Hello',
        createdAt: new Date().toISOString(),
      },
    ]
    ;(stored.messages[0] as Record<string, unknown>).futureMessageField = 'cta'
    await writeFile(file, JSON.stringify(stored))

    const read = (await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })) as unknown as Record<string, unknown> & { messages: Record<string, unknown>[] }
    assert.deepEqual(read.futureConversationField, { enabled: true })
    assert.equal(read.messages[0]?.futureMessageField, 'cta')

    await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'user', text: 'Next' }],
    })
    const after = JSON.parse(await readFile(file, 'utf8')) as {
      messages: Record<string, unknown>[]
    }
    assert.equal(after.messages[0]?.futureMessageField, 'cta')
  } finally {
    await fixture.cleanup()
  }
})

test('creates a conversation with a prompt, model, and effort snapshot', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id, title: 'v1 notes' },
    })

    assert.equal(conversation.schemaVersion, 1)
    assert.equal(conversation.typeId, 'release-notes')
    assert.equal(conversation.typeName, 'Release notes')
    assert.equal(conversation.systemPrompt, 'You write concise release notes.')
    assert.equal(conversation.modelId, 'deepseek-flash')
    assert.equal(conversation.effort, 'medium')
    assert.equal(conversation.title, 'v1 notes')
    assert.deepEqual(conversation.messages, [])

    const fileStat = await stat(conversationPath(fixture.root, conversation.id))
    assert.equal(fileStat.mode & 0o777, 0o600)
    const stored = JSON.parse(
      await readFile(conversationPath(fixture.root, conversation.id), 'utf8'),
    ) as {
      typeName: string
      systemPrompt: string
      modelId: string
      effort: string
    }
    assert.equal(stored.typeName, 'Release notes')
    assert.equal(stored.systemPrompt, 'You write concise release notes.')
    assert.equal(stored.modelId, 'deepseek-flash')
    assert.equal(stored.effort, 'medium')

    // A fresh read simulates a server restart.
    const reloaded = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.deepEqual(reloaded, conversation)
  } finally {
    await fixture.cleanup()
  }
})

test('starts a general conversation while the project config needs setup', async () => {
  const fixture = await createTempRoot()
  try {
    await writeFile(
      join(fixture.root, 'agent-center.config.ts'),
      'export default { unknownSetting: true }\n',
    )
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })
    assert.equal(conversation.agentWorktree, false)
    const stored = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.deepEqual(stored, conversation)
  } finally {
    await fixture.cleanup()
  }
})

test('the Database Update Agent works in the checkout even where agents get worktrees', async () => {
  const fixture = await createTempRoot()
  try {
    await writeFile(
      join(fixture.root, 'agent-center.config.ts'),
      'export default { workspaces: { agentWorktrees: true } }\n',
    )
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const custom = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })
    assert.equal(custom.agentWorktree, true)
    const database = await createAgentConversation({
      root: fixture.root,
      input: { typeId: DATABASE_UPDATE_AGENT_TYPE_ID },
    })
    assert.equal(database.agentWorktree, false)
    assert.equal(database.typeBuiltIn, true)
    assert.equal(database.typeName, 'Database Update Agent')
    // It writes the project's local agent types file, so it runs at the root.
    const creator = await createAgentConversation({
      root: fixture.root,
      input: { typeId: CUSTOM_AGENT_CREATOR_TYPE_ID },
    })
    assert.equal(creator.agentWorktree, false)
    assert.equal(creator.typeBuiltIn, true)
    assert.equal(creator.typeName, 'Custom Agent Creator')
    assert.equal(creator.modelId, 'claude-haiku-5-5')
    const task = await createAgentConversation({
      root: fixture.root,
      input: { typeId: 'task' },
    })
    assert.equal(task.agentWorktree, false)
    const assistant = await createAgentConversation({
      root: fixture.root,
      input: { typeId: SETUP_ASSISTANT_AGENT_TYPE_ID },
    })
    assert.equal(assistant.agentWorktree, false)
  } finally {
    await fixture.cleanup()
  }
})

test('preserves workspace and branch in conversation summaries', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: {
        typeId: type.id,
        workspaceId: 'worktree-123',
        workspaceBranch: 'feature/example',
      },
    })
    const stored = await getAgentConversation({ root: fixture.root, id: conversation.id })
    const groups = groupAgentConversationsByType({
      types: [type],
      conversations: [stored],
    })
    assert.equal(groups[0]?.conversations[0]?.workspaceId, 'worktree-123')
    assert.equal(groups[0]?.conversations[0]?.workspaceBranch, 'feature/example')
  } finally {
    await fixture.cleanup()
  }
})

test('a new conversation starts with the agent type default from settings', async () => {
  const fixture = await createTempRoot()
  try {
    await importProviderModel({
      root: fixture.root,
      providerName: 'DeepSeek',
      modelId: 'deepseek-flash',
      label: 'DeepSeek-V4.1 Flash',
    })
    const { type } = await createAgentType({
      root: fixture.root,
      input: typeInput({ defaultModelId: 'deepseek-flash', defaultEffort: 'low' }),
    })
    await setAgentTypeDefault({
      root: fixture.root,
      typeId: type.id,
      modelId: 'deepseek-flash',
      effort: 'high',
    })

    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })
    assert.equal(conversation.modelId, 'deepseek-flash')
    assert.equal(conversation.effort, 'high')

    // An explicit choice still wins over the type default.
    const explicit = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id, modelId: 'deepseek-flash', effort: 'low' },
    })
    assert.equal(explicit.modelId, 'deepseek-flash')
    assert.equal(explicit.effort, 'low')
  } finally {
    await fixture.cleanup()
  }
})

test('honors model and effort overrides when the conversation starts', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id, modelId: 'gpt-6.1-terra', effort: 'high' },
    })
    assert.equal(conversation.modelId, 'gpt-6.1-terra')
    assert.equal(conversation.effort, 'high')
    assert.equal(conversation.systemPrompt, type.systemPrompt)
  } finally {
    await fixture.cleanup()
  }
})

test('keeps the old snapshot after a type edit and gives new conversations the new values', async () => {
  const fixture = await createTempRoot()
  try {
    await createAgentType({ root: fixture.root, input: typeInput() })
    const first = await createAgentConversation({
      root: fixture.root,
      input: { typeId: 'release-notes' },
    })

    await updateAgentType({
      root: fixture.root,
      id: 'release-notes',
      input: {
        systemPrompt: 'You write detailed, grouped release notes.',
        defaultModelId: 'gpt-6.1-terra',
        defaultEffort: 'high',
      },
    })

    const unchanged = await getAgentConversation({ root: fixture.root, id: first.id })
    assert.equal(unchanged.systemPrompt, 'You write concise release notes.')
    assert.equal(unchanged.modelId, 'deepseek-flash')
    assert.equal(unchanged.effort, 'medium')

    const second = await createAgentConversation({
      root: fixture.root,
      input: { typeId: 'release-notes' },
    })
    assert.equal(second.systemPrompt, 'You write detailed, grouped release notes.')
    assert.equal(second.modelId, 'gpt-6.1-terra')
    assert.equal(second.effort, 'high')
    assert.notEqual(second.id, first.id)

    const { conversations } = await listAgentConversations({ root: fixture.root })
    assert.equal(conversations.length, 2)
    assert.equal(
      conversations.find((candidate) => candidate.id === first.id)?.systemPrompt,
      'You write concise release notes.',
    )
    assert.equal(
      conversations.find((candidate) => candidate.id === second.id)?.systemPrompt,
      'You write detailed, grouped release notes.',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('rejects unknown, archived, and feature-bound types', async () => {
  const fixture = await createTempRoot()
  try {
    await assert.rejects(
      createAgentConversation({ root: fixture.root, input: { typeId: 'missing-type' } }),
      /no longer exists/i,
    )
    await assert.rejects(
      createAgentConversation({
        root: fixture.root,
        input: { typeId: FEATURE_AGENT_TYPE_ID },
      }),
      /only starts conversations from a feature/i,
    )

    await createAgentType({ root: fixture.root, input: typeInput() })
    await setAgentTypeArchived({
      root: fixture.root,
      id: 'release-notes',
      archived: true,
    })
    // Archiving a project type deletes its file, so it can no longer start conversations.
    await assert.rejects(
      createAgentConversation({ root: fixture.root, input: { typeId: 'release-notes' } }),
      /no longer exists/i,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('appends messages, tracks working and error state, and persists across reads', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })

    const working = await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'user', text: 'Summarize the last release.' }],
    })
    assert.equal(working.messages.length, 1)
    assert.equal(working.messages[0].role, 'user')
    assert.ok(working.workingSince)
    assert.ok(working.lastActivityAt)

    const finished = await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'agent', text: 'Here are the notes.' }],
    })
    assert.equal(finished.messages.length, 2)
    assert.equal(finished.workingSince, undefined)
    assert.equal(finished.lastError, undefined)

    const failed = await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'error', text: 'The runtime stopped unexpectedly.' }],
    })
    assert.equal(failed.workingSince, undefined)
    assert.equal(failed.lastError, 'The runtime stopped unexpectedly.')

    const stored = JSON.parse(
      await readFile(conversationPath(fixture.root, conversation.id), 'utf8'),
    ) as {
      messages: { role: string }[]
    }
    assert.deepEqual(
      stored.messages.map((message) => message.role),
      ['user', 'agent', 'error'],
    )

    const reloaded = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.equal(reloaded.messages.length, 3)
    assert.equal(reloaded.lastError, 'The runtime stopped unexpectedly.')

    const retried = await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'user', text: 'Try again.' }],
    })
    assert.equal(retried.lastError, undefined)
    assert.ok(retried.workingSince)
    assert.ok(retried.messages.some((message) => message.role === 'error'))
  } finally {
    await fixture.cleanup()
  }
})

test('replies and failures mark a conversation unread until it is opened', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })

    const sent = await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'user', text: 'Write the notes.' }],
    })
    assert.equal(sent.unread, undefined)

    const replied = await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'agent', text: 'Done.' }],
    })
    assert.equal(replied.unread, true)

    const read = await updateAgentConversationInbox({
      root: fixture.root,
      id: conversation.id,
      action: 'read',
    })
    assert.equal(read.unread, undefined)
    assert.equal(
      (await getAgentConversation({ root: fixture.root, id: conversation.id })).unread,
      false,
    )

    const failed = await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'error', text: 'The runtime exited.' }],
    })
    assert.equal(failed.unread, true)
  } finally {
    await fixture.cleanup()
  }
})

test('inbox actions pin and settle a conversation without reordering it', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })
    await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'agent', text: 'Ready.' }],
    })
    const before = await getAgentConversation({ root: fixture.root, id: conversation.id })

    const pinned = await updateAgentConversationInbox({
      root: fixture.root,
      id: conversation.id,
      action: 'pin',
    })
    assert.ok(pinned.pinnedAt)
    const archived = await updateAgentConversationInbox({
      root: fixture.root,
      id: conversation.id,
      action: 'archive',
    })
    assert.ok(archived.archivedAt)

    const stored = await getAgentConversation({ root: fixture.root, id: conversation.id })
    assert.ok(stored.pinnedAt)
    assert.ok(stored.archivedAt)
    assert.equal(stored.lastActivityAt, before.lastActivityAt)
    assert.equal(stored.updatedAt, before.updatedAt)

    const restored = await updateAgentConversationInbox({
      root: fixture.root,
      id: conversation.id,
      action: 'unpin',
    })
    assert.equal(restored.pinnedAt, undefined)
    const unsettled = await updateAgentConversationInbox({
      root: fixture.root,
      id: conversation.id,
      action: 'unarchive',
    })
    assert.equal(unsettled.archivedAt, undefined)
  } finally {
    await fixture.cleanup()
  }
})

test('a new user message un-settles a settled conversation, a reply does not', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })
    await updateAgentConversationInbox({
      root: fixture.root,
      id: conversation.id,
      action: 'archive',
    })
    const replied = await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'agent', text: 'Still here.' }],
    })
    assert.ok(replied.archivedAt)

    const resumed = await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'user', text: 'One more change' }],
    })
    assert.equal(resumed.archivedAt, undefined)
    const stored = await getAgentConversation({ root: fixture.root, id: conversation.id })
    assert.equal(stored.archivedAt, undefined)
  } finally {
    await fixture.cleanup()
  }
})

test('deletes a conversation and its attachments, but not while it is working', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })
    const attachments = join(
      projectDataDirectory({ root: fixture.root }),
      'conversation-attachments',
      conversation.id,
    )
    await mkdir(attachments, { recursive: true })
    await writeFile(join(attachments, 'file.txt'), 'stored')

    await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'user', text: 'Write the notes.' }],
    })
    await assert.rejects(
      () => deleteAgentConversation({ root: fixture.root, id: conversation.id }),
      /still responding/i,
    )

    await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'agent', text: 'Done.' }],
    })
    const removed = await deleteAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.equal(removed.id, conversation.id)
    await assert.rejects(() =>
      readFile(conversationPath(fixture.root, conversation.id), 'utf8'),
    )
    await assert.rejects(() => readdir(attachments))
    assert.deepEqual(
      (await listAgentConversations({ root: fixture.root })).conversations,
      [],
    )
    await assert.rejects(
      () => deleteAgentConversation({ root: fixture.root, id: conversation.id }),
      /no longer exists/i,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('caps the stored message history at the message limit', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })
    const messages = Array.from({ length: 205 }, (_, index) => ({
      role: 'user' as const,
      text: `Message ${index}`,
    }))
    const updated = await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages,
    })
    assert.equal(updated.messages.length, 200)
    assert.equal(updated.messages[0].text, 'Message 5')
    assert.equal(updated.messages[199].text, 'Message 204')
  } finally {
    await fixture.cleanup()
  }
})

test('updates model and effort overrides without changing the prompt snapshot', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })
    const updated = await updateAgentConversation({
      root: fixture.root,
      id: conversation.id,
      input: { modelId: 'gpt-6.1-terra', effort: 'high', title: 'Renamed' },
    })
    assert.equal(updated.modelId, 'gpt-6.1-terra')
    assert.equal(updated.effort, 'high')
    assert.equal(updated.title, 'Renamed')
    assert.equal(updated.systemPrompt, type.systemPrompt)
    await assert.rejects(
      updateAgentConversation({ root: fixture.root, id: conversation.id, input: {} }),
      /at least one/i,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('isolates corrupt conversation files while preserving valid conversations', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const first = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })
    const second = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id, title: 'Second' },
    })

    const brokenFile = join(conversationsDirectory(fixture.root), 'broken.json')
    await writeFile(brokenFile, '{ not valid json', 'utf8')
    const invalidFile = join(conversationsDirectory(fixture.root), 'invalid.json')
    await writeFile(invalidFile, `${JSON.stringify({ schemaVersion: 1 })}\n`, 'utf8')

    const { conversations, errors } = await listAgentConversations({ root: fixture.root })
    assert.equal(conversations.length, 2)
    assert.deepEqual(
      conversations.map((conversation) => conversation.id).sort(),
      [first.id, second.id].sort(),
    )
    assert.equal(errors.length, 2)
    assert.ok(
      errors.some(
        (error) =>
          error.file.endsWith('broken.json') && /not valid JSON/i.test(error.message),
      ),
    )
    assert.ok(
      errors.some(
        (error) => error.file.endsWith('invalid.json') && /invalid/i.test(error.message),
      ),
    )

    // Corrupt files are reported, never deleted.
    assert.equal(await readFile(brokenFile, 'utf8'), '{ not valid json')
    assert.equal(
      await readFile(invalidFile, 'utf8'),
      `${JSON.stringify({ schemaVersion: 1 })}\n`,
    )
    assert.deepEqual(
      await getAgentConversation({ root: fixture.root, id: first.id }),
      first,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('returns an empty list when the conversations directory is missing', async () => {
  const fixture = await createTempRoot()
  try {
    const view = await listAgentConversations({ root: fixture.root })
    assert.deepEqual(view, { conversations: [], errors: [] })
  } finally {
    await fixture.cleanup()
  }
})

test('rejects a missing conversation and unsafe ids', async () => {
  const fixture = await createTempRoot()
  try {
    await assert.rejects(
      getAgentConversation({ root: fixture.root, id: 'not-a-real-conversation' }),
      /no longer exists/i,
    )
    await assert.rejects(
      getAgentConversation({ root: fixture.root, id: '../../etc/passwd' }),
      /id is invalid/i,
    )
    await assert.rejects(
      updateAgentConversation({
        root: fixture.root,
        id: 'not-a-real-conversation',
        input: { effort: 'low' },
      }),
      /no longer exists/i,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('persists and clears the runtime session fields', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })

    const running = await updateAgentConversationRuntime({
      root: fixture.root,
      id: conversation.id,
      patch: {
        threadId: 'thread-1',
        dshSessionId: 'session-1',
        workingSince: '2026-01-01T00:00:00.000Z',
      },
    })
    assert.equal(running.threadId, 'thread-1')
    assert.equal(running.dshSessionId, 'session-1')
    assert.equal(running.workingSince, '2026-01-01T00:00:00.000Z')

    const failed = await updateAgentConversationRuntime({
      root: fixture.root,
      id: conversation.id,
      patch: {
        lastError: 'Runtime unavailable.',
        lastActivityAt: '2026-01-01T00:01:00.000Z',
      },
    })
    assert.equal(failed.lastError, 'Runtime unavailable.')
    assert.equal(failed.lastActivityAt, '2026-01-01T00:01:00.000Z')

    const cleared = await updateAgentConversationRuntime({
      root: fixture.root,
      id: conversation.id,
      patch: { threadId: null, dshSessionId: null, workingSince: null, lastError: null },
    })
    assert.equal(cleared.threadId, undefined)
    assert.equal(cleared.dshSessionId, undefined)
    assert.equal(cleared.workingSince, undefined)
    assert.equal(cleared.lastError, undefined)

    const reloaded = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    // Persisted JSON drops cleared optional fields; compare the stored shape.
    assert.deepEqual(reloaded, JSON.parse(JSON.stringify(cleared)))
  } finally {
    await fixture.cleanup()
  }
})

test('groups conversations by type and keeps archived type groups visible', async () => {
  const fixture = await createTempRoot()
  try {
    await createAgentType({ root: fixture.root, input: typeInput() })
    await createAgentType({
      root: fixture.root,
      input: typeInput({ name: 'Docs helper', systemPrompt: 'You write documentation.' }),
    })
    const releaseOne = await createAgentConversation({
      root: fixture.root,
      input: { typeId: 'release-notes' },
    })
    const releaseTwo = await createAgentConversation({
      root: fixture.root,
      input: { typeId: 'release-notes' },
    })
    const docs = await createAgentConversation({
      root: fixture.root,
      input: { typeId: 'docs-helper' },
    })

    await setAgentTypeArchived({
      root: fixture.root,
      id: 'release-notes',
      archived: true,
    })

    const { types } = await listAgentTypes({ root: fixture.root, includeArchived: true })
    const { conversations } = await listAgentConversations({ root: fixture.root })
    assert.equal(conversations.length, 3)

    // The archived type's file is gone; its conversations form an archived group
    // from their snapshots, after the types that still exist.
    const groups = groupAgentConversationsByType({ types, conversations })
    assert.deepEqual(
      groups.map((group) => group.typeId),
      ['docs-helper', 'release-notes'],
    )
    groups.reverse()
    assert.equal(groups[0].typeName, 'Release notes')
    assert.equal(groups[0].archived, true)
    assert.deepEqual(
      groups[0].conversations.map((conversation) => conversation.id).sort(),
      [releaseOne.id, releaseTwo.id].sort(),
    )
    assert.equal(groups[1].archived, false)
    assert.deepEqual(
      groups[1].conversations.map((conversation) => conversation.id),
      [docs.id],
    )
    // The Agent Center type is feature-bound and never groups generic conversations.
    assert.equal(
      groups.some((group) => group.typeId === FEATURE_AGENT_TYPE_ID),
      false,
    )

    // Snapshots survive the type edit/archive.
    assert.equal(groups[0].conversations[0].typeName, 'Release notes')
  } finally {
    await fixture.cleanup()
  }
})

test('an answer to agent questions is kept in the thread without restarting the turn', async () => {
  const fixture = await createTempRoot()
  try {
    const { type } = await createAgentType({ root: fixture.root, input: typeInput() })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id },
    })
    const working = await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'user', text: 'Plan it' }],
    })
    const record = recordQuestionAnswers({
      question: {
        questions: [
          { id: 'q1', question: 'Which plan?' },
          { id: 'q2', question: 'Which  tools?\nPick any.' },
          { id: 'q3', question: 'Anything else?' },
        ],
      },
      answer: {
        answers: [
          { id: 'q1', selected: ['Plan A'] },
          { id: 'q2', selected: ['Lint'], custom: 'Typecheck' },
          { id: 'q3', selected: [] },
        ],
      },
    })
    assert.deepEqual(record.answers, [
      { question: 'Which plan?', answer: 'Plan A' },
      { question: 'Which tools? Pick any.', answer: 'Lint, Typecheck' },
      { question: 'Anything else?', answer: '' },
    ])
    assert.match(record.text, /Q1 · Which plan\?\nAnswer: Plan A/)
    assert.match(record.text, /Q3 · Anything else\?\nNo answer/)

    const answered = await appendAgentConversationMessages({
      root: fixture.root,
      id: conversation.id,
      messages: [{ role: 'user', text: record.text, answers: record.answers }],
    })
    assert.equal(answered.workingSince, working.workingSince)
    const reloaded = await getAgentConversation({
      root: fixture.root,
      id: conversation.id,
    })
    assert.deepEqual(reloaded.messages[1]?.answers, record.answers)
  } finally {
    await fixture.cleanup()
  }
})
