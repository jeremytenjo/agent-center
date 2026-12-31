import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createAgentConversation,
  getAgentConversation,
} from '../src/core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { dailyContentTiming } from '../src/modules/content/core/scheduling/dailyContentTiming/dailyContentTiming'
import { mutateDailyContentState } from '../src/modules/content/core/scheduling/dailyContentState/dailyContentState'
import { dailyRunInProgress } from '../src/modules/content/core/scheduling/dailyRunInProgress/dailyRunInProgress'
import { spreadPostingSlots } from '../src/modules/content/core/scheduling/spreadPostingSlots/spreadPostingSlots'
import {
  publishLockHolder,
  takePublishLock,
} from '../src/modules/content/core/publishing/publishLock/publishLock'
import {
  claimDuePortfolioPublishes,
  readPortfolioSchedule,
  schedulePortfolioPublishes,
} from '../src/modules/content/core/publishing/portfolioSchedule/portfolioSchedule'
import { CONTENT_AGENT_TYPE_ID } from '../src/schemas/agentType.schema'
import { dailyContentSource } from '../desktop/scheduler/dailyContentSource/dailyContentSource'

const evening = {
  enabled: true,
  postingTimes: ['09:00', '13:00', '18:00'],
  generationTime: '23:30',
  timeZone: 'America/Toronto',
}

const project = async (t: test.TestContext, name: string) => {
  const root = await mkdtemp(join(tmpdir(), `${name}-`))
  t.after(() => rm(root, { recursive: true, force: true }))
  execFileSync('git', ['init', '-q', root])
  await writeFile(join(root, 'content-scheduling.json'), JSON.stringify(evening))
  return root
}

/** A Content Agent conversation whose turn is still running. */
const workingConversation = async (root: string) => {
  const conversation = await createAgentConversation({
    root,
    input: { typeId: CONTENT_AGENT_TYPE_ID, title: 'Run' },
  })
  await appendAgentConversationMessages({
    root,
    id: conversation.id,
    messages: [{ role: 'user', text: 'Draft the posts' }],
  })
  return conversation.id
}

const finish = (root: string, id: string) =>
  appendAgentConversationMessages({
    root,
    id,
    messages: [{ role: 'agent', text: 'Done' }],
  })

test('a nightly run that waited past midnight still counts for its night', () => {
  // 00:40 Toronto on Dec 31: Dec 30's 23:30 run has not happened yet.
  const late = dailyContentTiming({
    settings: evening,
    now: new Date('2026-12-31T05:40:00Z'),
  })
  assert.equal(late.day, '2026-12-30')
  assert.equal(late.due, true)
  assert.equal(
    dailyContentTiming({
      settings: evening,
      now: new Date('2026-12-31T05:40:00Z'),
      lastDay: '2026-12-30',
    }).due,
    false,
  )
  // Past the 8-hour grace it is not a backfill.
  assert.equal(
    dailyContentTiming({ settings: evening, now: new Date('2026-12-31T13:00:00Z') }).due,
    false,
  )
})

test('posting slots move 15 minutes at a time to keep clear of other projects', () => {
  const { slots } = spreadPostingSlots({
    slots: ['2027-01-07T14:00:00.000Z', '2027-01-07T18:00:00.000Z'],
    destinations: new Set(['x', 'portfolio']),
    others: [
      { destination: 'x', scheduledAt: '2027-01-07T14:00:00.000Z' },
      { destination: 'x', scheduledAt: '2027-01-07T14:15:00.000Z' },
      // Another destination does not move the slot.
      { destination: 'reddit', scheduledAt: '2027-01-07T18:00:00.000Z' },
    ],
    taken: () => false,
  })
  assert.deepEqual(slots, ['2027-01-07T14:30:00.000Z', '2027-01-07T18:00:00.000Z'])
})

test('the nightly queue starts one project at a time and waits for a running one', async (t) => {
  const first = await project(t, 'queue-first')
  const second = await project(t, 'queue-second')
  const now = new Date('2026-12-31T04:40:00Z')
  const source = dailyContentSource({
    projects: () => [
      { path: first, available: true },
      { path: second, available: true },
    ],
    globalRoot: () => first,
  })
  assert.deepEqual((await source.peek({ now })).due, [first])

  const conversationId = await workingConversation(first)
  await mutateDailyContentState({
    root: first,
    mutate: (state) => {
      state.runs.push({
        day: '2026-12-30',
        at: new Date(now.getTime() - 5 * 60_000).toISOString(),
        status: 'started',
        conversationIds: [conversationId],
      })
    },
  })
  assert.equal(await dailyRunInProgress({ root: first, now }), true)
  assert.deepEqual((await source.peek({ now })).due, [])

  await finish(first, conversationId)
  assert.equal(await dailyRunInProgress({ root: first, now }), false)
  assert.deepEqual((await source.peek({ now })).due, [second])
})

test('a run that is still starting holds the queue only briefly', async (t) => {
  const root = await project(t, 'queue-starting')
  const now = new Date('2026-12-31T04:40:00Z')
  await mutateDailyContentState({
    root,
    mutate: (state) => {
      state.runs.push({
        day: '2026-12-30',
        at: now.toISOString(),
        status: 'started',
        conversationIds: [],
      })
    },
  })
  assert.equal(await dailyRunInProgress({ root, now }), true)
  assert.equal(
    await dailyRunInProgress({ root, now: new Date(now.getTime() + 10 * 60_000) }),
    false,
  )
})

test('the publishing lock holds while its conversation works', async (t) => {
  const root = await project(t, 'publish-lock')
  const now = new Date()
  assert.equal((await publishLockHolder({ now })).holder, null)
  const conversationId = await workingConversation(root)
  await takePublishLock({
    root,
    conversationId,
    contentId: randomUUID(),
    startedAt: now.toISOString(),
  })
  assert.equal((await publishLockHolder({ now })).holder?.conversationId, conversationId)
  await finish(root, conversationId)
  assert.equal(
    (await getAgentConversation({ root, id: conversationId })).workingSince,
    undefined,
  )
  assert.equal((await publishLockHolder({ now })).holder, null)
})

test('publishes start one post at a time and wait, not miss, behind the lock', async (t) => {
  const repositoryRoot = await project(t, 'publish-claim')
  await mkdir(join(repositoryRoot, 'content'), { recursive: true })
  const now = new Date()
  const [early, later] = [randomUUID(), randomUUID()]
  const accountId = randomUUID()
  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000).toISOString()
  await schedulePortfolioPublishes({
    repositoryRoot,
    items: [
      { contentId: later, accountId, scheduledAt: at(-1) },
      { contentId: early, accountId, scheduledAt: at(-2) },
      {
        contentId: early,
        accountId: randomUUID(),
        destination: 'x',
        scheduledAt: at(-2),
      },
    ],
  })

  // Held: nothing starts, and every due publish starts waiting.
  const held = await claimDuePortfolioPublishes({ repositoryRoot, now, hold: true })
  assert.equal(held.claimed.length, 0)
  let items = (await readPortfolioSchedule({ repositoryRoot })).items
  assert.ok(items.every((item) => item.status === 'scheduled' && item.waitingSince))

  // An hour later, waiting publishes are still due; only the earliest post starts.
  const hourLater = new Date(now.getTime() + 60 * 60_000)
  const { claimed } = await claimDuePortfolioPublishes({ repositoryRoot, now: hourLater })
  assert.deepEqual(
    claimed.map((item) => item.contentId),
    [early, early],
  )
  items = (await readPortfolioSchedule({ repositoryRoot })).items
  assert.equal(items.find((item) => item.contentId === later)?.status, 'scheduled')

  // Past the queue window, a waiting publish is reported instead of started.
  const tooLate = new Date(now.getTime() + 7 * 60 * 60_000)
  assert.equal(
    (await claimDuePortfolioPublishes({ repositoryRoot, now: tooLate })).claimed.length,
    0,
  )
  items = (await readPortfolioSchedule({ repositoryRoot })).items
  const missed = items.find((item) => item.contentId === later)
  assert.equal(missed?.status, 'failed')
  assert.match(missed?.error ?? '', /waited too long/)
})
