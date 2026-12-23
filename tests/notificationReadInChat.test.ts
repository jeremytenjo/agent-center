import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createAgentConversation,
  updateAgentConversationInbox,
} from '../src/core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import {
  listNotifications,
  syncConversationActivityNotifications,
} from '../src/core/agents/notifications/notifications'

const agentTurn = async (props: { root: string; id: string; text: string }) => {
  // Each turn gets its own activity timestamp, and so its own notification.
  await new Promise((resolve) => setTimeout(resolve, 5))
  await appendAgentConversationMessages({
    root: props.root,
    id: props.id,
    messages: [{ role: 'user', text: 'Go' }],
  })
  await appendAgentConversationMessages({
    root: props.root,
    id: props.id,
    messages: [{ role: 'agent', text: props.text }],
  })
}

const inbox = async (root: string) =>
  listNotifications({ root, scope: { kind: 'global' } })

test('reading a conversation in chat marks its activity notifications read', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-notification-read-'))
  try {
    const conversation = await createAgentConversation({
      root,
      input: { typeId: 'task', title: 'Fix the bug' },
    })
    await agentTurn({ root, id: conversation.id, text: 'First reply' })
    await syncConversationActivityNotifications({ root })
    assert.equal((await inbox(root)).unreadCount, 1)

    // Reading the latest message settles the existing entry on the next sync.
    await updateAgentConversationInbox({ root, id: conversation.id, action: 'read' })
    await syncConversationActivityNotifications({ root })
    let view = await inbox(root)
    assert.equal(view.notifications.length, 1)
    assert.equal(view.unreadCount, 0)

    // A turn read in chat before the sync runs never shows up as unread.
    await agentTurn({ root, id: conversation.id, text: 'Second reply' })
    await updateAgentConversationInbox({ root, id: conversation.id, action: 'read' })
    const synced = await syncConversationActivityNotifications({ root })
    assert.equal(synced.created.length, 1)
    assert.ok(synced.created[0]?.readAt)
    view = await inbox(root)
    assert.equal(view.notifications.length, 2)
    assert.equal(view.unreadCount, 0)

    // An unread turn stays unread.
    await agentTurn({ root, id: conversation.id, text: 'Third reply' })
    await syncConversationActivityNotifications({ root })
    assert.equal((await inbox(root)).unreadCount, 1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
