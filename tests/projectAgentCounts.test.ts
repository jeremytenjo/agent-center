import { strict as assert } from 'node:assert'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  createAgentConversation,
  updateAgentConversationInbox,
} from '../src/core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { readProjectAgentCounts } from '../src/core/agents/projectAgentCounts/projectAgentCounts'

test('readProjectAgentCounts counts running and unread non-archived conversations', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ac-project-counts-'))
  try {
    // 1. Running conversation (user message sent, agent working)
    const running = await createAgentConversation({
      root,
      input: { typeId: 'task', title: 'Running task' },
    })
    await appendAgentConversationMessages({
      root,
      id: running.id,
      messages: [{ role: 'user', text: 'Work on this' }],
    })

    // 2. Unread finished conversation (agent replied)
    const unread = await createAgentConversation({
      root,
      input: { typeId: 'task', title: 'Unread task' },
    })
    await appendAgentConversationMessages({
      root,
      id: unread.id,
      messages: [
        { role: 'user', text: 'Do this' },
        { role: 'agent', text: 'Done!' },
      ],
    })

    // 3. Read finished conversation (marked read)
    const read = await createAgentConversation({
      root,
      input: { typeId: 'task', title: 'Read task' },
    })
    await appendAgentConversationMessages({
      root,
      id: read.id,
      messages: [
        { role: 'user', text: 'Hello' },
        { role: 'agent', text: 'Hi' },
      ],
    })
    await updateAgentConversationInbox({ root, id: read.id, action: 'read' })

    // 4. Archived unread conversation (ignored)
    const archived = await createAgentConversation({
      root,
      input: { typeId: 'task', title: 'Archived task' },
    })
    await appendAgentConversationMessages({
      root,
      id: archived.id,
      messages: [
        { role: 'user', text: 'Old' },
        { role: 'agent', text: 'Done' },
      ],
    })
    await updateAgentConversationInbox({ root, id: archived.id, action: 'archive' })

    assert.deepEqual(await readProjectAgentCounts({ root, supervisorAlive: true }), {
      runningCount: 1,
      unreadCount: 1,
    })

    // When no supervisor is alive, stale workingSince is not counted as running.
    assert.deepEqual(await readProjectAgentCounts({ root, supervisorAlive: false }), {
      runningCount: 0,
      unreadCount: 1,
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
