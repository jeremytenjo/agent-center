import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import {
  createAgentConversation,
  getAgentConversation,
} from '../src/core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { mutateContent } from '../src/modules/content/core/content/contentIndex/contentIndex'
import { contentRequest } from '../src/modules/content/core/content/contentRequest/contentRequest'
import { postConversationId } from '../src/modules/content/core/content/postConversation/postConversation'

async function fixture(props: { t: TestContext }) {
  const root = await mkdtemp(join(tmpdir(), 'agent-post-chat-'))
  props.t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', root])
  const { project } = await resolveActivityProject({ root })
  const created = await mutateContent({
    project,
    request: {
      action: 'create',
      category: 'posts',
      fields: { title: 'Faster search', type: 'article' },
    },
  })
  assert.ok('entry' in created && created.entry)
  return { root, project, id: created.entry.id, path: created.entry.path }
}

type Found = {
  conversation: {
    id: string
    typeId: string
    title?: string
    subject?: { kind: string; contentId: string }
  } | null
}

test('a post has no conversation until one is started, then always the same one', async (t) => {
  const { root, id } = await fixture({ t })
  const ask = (create: boolean) =>
    contentRequest({
      root,
      request: { operation: 'post.conversation', id, create },
    }) as Promise<Found>
  assert.equal((await ask(false)).conversation, null)
  const started = (await ask(true)).conversation
  assert.ok(started)
  assert.equal(started.id, postConversationId({ contentId: id }).id)
  assert.equal(started.typeId, 'content-agent')
  assert.equal(started.title, 'Post: Faster search')
  assert.deepEqual(started.subject, { kind: 'post', contentId: id })
  assert.equal((await ask(true)).conversation?.id, started.id)
  assert.equal((await ask(false)).conversation?.id, started.id)
  // The agent edits the post in the repository, never in an agent worktree.
  const stored = await getAgentConversation({ root, id: started.id })
  assert.equal(stored.agentWorktree, false)
})

test('post conversations are listed by content id and unknown posts are refused', async (t) => {
  const { root, id } = await fixture({ t })
  await contentRequest({
    root,
    request: { operation: 'post.conversation', id, create: true },
  })
  const listed = (await contentRequest({
    root,
    request: { operation: 'post.conversations', ids: [id, 'another-post'] },
  })) as { conversations: Record<string, { id: string }> }
  assert.deepEqual(Object.keys(listed.conversations), [id])
  await assert.rejects(
    contentRequest({
      root,
      request: { operation: 'post.conversation', id: 'missing-post', create: true },
    }),
    /not found/,
  )
})

async function railConversation(props: { root: string; createdPath?: string }) {
  const conversation = await createAgentConversation({
    root: props.root,
    input: { typeId: 'content-agent', title: 'Write a post' },
  })
  // A Content Agent conversation from the rail edits posts in the repository.
  assert.equal(conversation.agentWorktree, false)
  if (props.createdPath)
    await appendAgentConversationMessages({
      root: props.root,
      id: conversation.id,
      messages: [
        { role: 'user', text: 'create a new post' },
        {
          role: 'agent',
          text: 'Created it.',
          changes: [{ path: props.createdPath + '/index.md', kind: 'A' }],
        },
      ],
    })
  return conversation
}

test("a rail conversation that created a post becomes that post's conversation", async (t) => {
  const { root, id, path } = await fixture({ t })
  const unrelated = await railConversation({ root })
  const creator = await railConversation({ root, createdPath: path })
  const found = (await contentRequest({
    root,
    request: { operation: 'post.conversation', id },
  })) as Found
  assert.equal(found.conversation?.id, creator.id)
  assert.deepEqual(found.conversation?.subject, { kind: 'post', contentId: id })
  assert.deepEqual((await getAgentConversation({ root, id: creator.id })).subject, {
    kind: 'post',
    contentId: id,
  })
  assert.equal(
    (await getAgentConversation({ root, id: unrelated.id })).subject,
    undefined,
  )
  // Starting the post's conversation now finds the linked one instead of a new one.
  const started = (await contentRequest({
    root,
    request: { operation: 'post.conversation', id, create: true },
  })) as Found
  assert.equal(started.conversation?.id, creator.id)
  const listed = (await contentRequest({
    root,
    request: { operation: 'post.conversations', ids: [id] },
  })) as { conversations: Record<string, { id: string }> }
  assert.equal(listed.conversations[id]?.id, creator.id)
})

test('a post that already has a conversation keeps it', async (t) => {
  const { root, id, path } = await fixture({ t })
  const started = (await contentRequest({
    root,
    request: { operation: 'post.conversation', id, create: true },
  })) as Found
  const later = await railConversation({ root, createdPath: path })
  const found = (await contentRequest({
    root,
    request: { operation: 'post.conversation', id },
  })) as Found
  assert.equal(found.conversation?.id, started.conversation?.id)
  assert.equal((await getAgentConversation({ root, id: later.id })).subject, undefined)
})
