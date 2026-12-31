import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createAgentConversation,
  updateAgentConversationRuntime,
} from '../src/core/agents/agentConversations/agentConversations'
import { schedulePortfolioPublishes } from '../src/modules/content/core/publishing/portfolioSchedule/portfolioSchedule'
import { takePublishLock } from '../src/modules/content/core/publishing/publishLock/publishLock'
import { CONTENT_AGENT_TYPE_ID } from '../src/schemas/agentType.schema'
import {
  postingQueueLine,
  readPostingQueue,
} from '../desktop/tray/postingQueue/postingQueue'
import { trayCountTitle } from '../desktop/tray/tray'

test('the menu bar counts queued scheduled posts while one is being published', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'posting-queue-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', root])
  const now = new Date()
  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString()

  assert.deepEqual(await readPostingQueue({ directories: [root], now }), {
    queue: undefined,
  })

  const [posting, waiting, later] = [randomUUID(), randomUUID(), randomUUID()]
  await schedulePortfolioPublishes({
    repositoryRoot: root,
    items: [
      // Two destinations of one waiting post count once.
      { contentId: waiting, accountId: randomUUID(), scheduledAt: at(-2) },
      {
        contentId: waiting,
        accountId: randomUUID(),
        destination: 'x',
        scheduledAt: at(-2),
      },
      // Not due yet: not queued.
      { contentId: later, accountId: randomUUID(), scheduledAt: at(60) },
    ],
  })
  const { queue: waitingOnly } = await readPostingQueue({ directories: [root], now })
  assert.deepEqual(waitingOnly, { queued: 1 })
  assert.equal(postingQueueLine({ queue: waitingOnly }), '1 scheduled post queued')

  const conversation = await createAgentConversation({
    root,
    input: { typeId: CONTENT_AGENT_TYPE_ID, title: 'Post: Faster builds' },
  })
  await updateAgentConversationRuntime({
    root,
    id: conversation.id,
    patch: { workingSince: now.toISOString() },
  })
  await takePublishLock({
    root,
    conversationId: conversation.id,
    contentId: posting,
    startedAt: now.toISOString(),
  })
  const { queue } = await readPostingQueue({ directories: [root], now })
  assert.deepEqual(queue, { posting: { title: 'Faster builds' }, queued: 1 })
  assert.equal(
    postingQueueLine({ queue }),
    'Posting “Faster builds” · 1 scheduled post queued',
  )
})

test('the badge shows the outbox and the queued count beside the other badges', () => {
  assert.equal(trayCountTitle({ count: 31, posting: { queued: 2 } }), '📤2 31')
  assert.equal(trayCountTitle({ count: 0, posting: { queued: 0 } }), '📤')
  assert.equal(
    trayCountTitle({ count: 31, computerUse: true, posting: { queued: 2 } }),
    '🖥 📤2 31',
  )
})
