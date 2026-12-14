import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { resolveActivityProject } from '../src/core/activity/projectActivity/projectActivity'
import { getAgentConversation } from '../src/core/agents/agentConversations/agentConversations'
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
  return { root, project, id: created.entry.id }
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
