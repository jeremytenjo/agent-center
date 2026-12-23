import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createAgentConversation,
  getAgentConversation,
} from '../src/core/agents/agentConversations/agentConversations'
import { createAgentType } from '../src/core/agents/agentTypes/agentTypeMutations/agentTypeMutations'
import { createConversationRunner } from '../src/server/agents/conversationRunner/conversationRunner'

process.env.DEEPSEEK_API_KEY ??= 'test-key'

const createUntitled = async (props: { root: string; title?: string }) => {
  const { type } = await createAgentType({
    root: props.root,
    input: {
      name: 'Helper',
      description: 'Helps.',
      systemPrompt: 'You help.',
      defaultModelId: 'deepseek-flash',
      defaultEffort: 'high',
    },
  })
  const conversation = await createAgentConversation({
    root: props.root,
    input: { typeId: type.id, ...(props.title ? { title: props.title } : {}) },
  })
  return conversation
}

test('a held first message names an untitled conversation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'held-title-test-'))
  try {
    const runner = createConversationRunner({ root })
    const conversation = await createUntitled({ root })
    assert.equal(conversation.title, undefined)
    await runner.nameFromHeldMessage({
      conversationId: conversation.id,
      message: 'what does the grey button mean?',
    })
    const named = await getAgentConversation({ root, id: conversation.id })
    assert.equal(named.title, 'what does the grey button mean?')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a held message keeps a title the conversation already has', async () => {
  const root = await mkdtemp(join(tmpdir(), 'held-title-test-'))
  try {
    const runner = createConversationRunner({ root })
    const conversation = await createUntitled({ root, title: 'Release notes' })
    await runner.nameFromHeldMessage({
      conversationId: conversation.id,
      message: 'Something else entirely',
    })
    const kept = await getAgentConversation({ root, id: conversation.id })
    assert.equal(kept.title, 'Release notes')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
