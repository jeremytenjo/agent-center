import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createAgentConversation,
  getAgentConversation,
  updateAgentConversation,
} from '../src/core/agents/agentConversations/agentConversations'
import { refineConversationTitle } from '../src/server/agents/conversationRunner/utils/refineConversationTitle'

const settle = <T>(write: () => Promise<T>): Promise<T> => write()

const withConversation = async (
  run: (props: { root: string; id: string }) => Promise<void>,
): Promise<void> => {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-title-'))
  try {
    const conversation = await createAgentConversation({
      root,
      input: { typeId: 'task' },
    })
    await updateAgentConversation({
      root,
      id: conversation.id,
      input: { title: 'Use black and white logos of the actual companies' },
    })
    await run({ root, id: conversation.id })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

test('replaces the first-message placeholder with the generated title', async () => {
  await withConversation(async ({ root, id }) => {
    await refineConversationTitle({
      root,
      conversationId: id,
      placeholder: 'Use black and white logos of the actual companies',
      message: 'Use black and white logos of the actual companies',
      settle,
      generate: async () => ({ title: 'Monochrome company logos' }),
    })
    assert.equal(
      (await getAgentConversation({ root, id })).title,
      'Monochrome company logos',
    )
  })
})

test('keeps a title the user changed, and the placeholder when the model fails', async () => {
  await withConversation(async ({ root, id }) => {
    await refineConversationTitle({
      root,
      conversationId: id,
      placeholder: 'Use black and white logos of the actual companies',
      message: 'Use black and white logos of the actual companies',
      settle,
      generate: async () => {
        throw new Error('No model configured')
      },
    })
    assert.equal(
      (await getAgentConversation({ root, id })).title,
      'Use black and white logos of the actual companies',
    )
    await updateAgentConversation({ root, id, input: { title: 'Logo colors' } })
    await refineConversationTitle({
      root,
      conversationId: id,
      placeholder: 'Use black and white logos of the actual companies',
      message: 'Use black and white logos of the actual companies',
      settle,
      generate: async () => ({ title: 'Monochrome company logos' }),
    })
    assert.equal((await getAgentConversation({ root, id })).title, 'Logo colors')
  })
})
