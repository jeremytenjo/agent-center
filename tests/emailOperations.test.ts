import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  readArchivedSentThreads,
  setArchivedSentThread,
} from '../src/modules/email/core/archivedSentThreads/archivedSentThreads'

import {
  mapWithConcurrency,
  summarizeListedThreads,
} from '../src/modules/email/core/emailOperations/listEmailThreads/listEmailThreads'
import {
  forgetThreadSummary,
  type ThreadSummaryCache,
} from '../src/modules/email/core/emailOperations/threadSummaryCache/threadSummaryCache'
import {
  gmailRetryDelayMs,
  isGmailRateLimited,
} from '../src/modules/email/core/emailOperations/utils/gmailCall/gmailCall'

const quotaBody = JSON.stringify({
  error: {
    code: 403,
    message:
      "Quota exceeded for quota metric 'Total Query Cost' and limit 'Units per minute per user' of service 'gmail.googleapis.com'.",
    errors: [{ reason: 'rateLimitExceeded' }],
  },
})

test('isGmailRateLimited recognizes quota and rate responses only', () => {
  assert.equal(isGmailRateLimited({ status: 403, body: quotaBody }), true)
  assert.equal(isGmailRateLimited({ status: 429, body: '' }), true)
  assert.equal(
    isGmailRateLimited({
      status: 403,
      body: '{"error":{"message":"Insufficient Permission"}}',
    }),
    false,
  )
  assert.equal(isGmailRateLimited({ status: 500, body: quotaBody }), false)
})

test('gmailRetryDelayMs honors Retry-After and caps backoff', () => {
  assert.equal(gmailRetryDelayMs({ attempt: 0, retryAfter: '2' }), 2_000)
  assert.equal(gmailRetryDelayMs({ attempt: 0, retryAfter: '600' }), 8_000)
  const first = gmailRetryDelayMs({ attempt: 0, retryAfter: null })
  assert.ok(first >= 1_000 && first < 1_250)
  assert.equal(gmailRetryDelayMs({ attempt: 10, retryAfter: null }), 8_000)
})

test('mapWithConcurrency keeps order and never exceeds the limit', async () => {
  let inFlight = 0
  let peak = 0
  const results = await mapWithConcurrency({
    items: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    limit: 3,
    run: async (value) => {
      inFlight += 1
      peak = Math.max(peak, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 5))
      inFlight -= 1
      return value * 2
    },
  })
  assert.deepEqual(results, [2, 4, 6, 8, 10, 12, 14, 16, 18, 20])
  assert.equal(peak, 3)
})

const thread = (id: string, historyId: string, subject: string) => ({
  id,
  historyId,
  messages: [
    {
      id: `${id}-m1`,
      threadId: id,
      labelIds: ['INBOX', 'UNREAD'],
      snippet: 'hello',
      payload: { headers: [{ name: 'Subject', value: subject }] },
    },
  ],
})

test('summarizeListedThreads reads only threads whose historyId changed', async () => {
  const cache: ThreadSummaryCache = new Map()
  const fetched: string[] = []
  const subjects: Record<string, string> = { a: 'First', b: 'Second' }
  const history: Record<string, string> = { a: '1', b: '1' }
  const fetchThread = async (id: string) => {
    fetched.push(id)
    return thread(id, history[id] ?? '0', subjects[id] ?? '')
  }

  const first = await summarizeListedThreads({
    accountKey: 'work',
    listed: [
      { id: 'a', historyId: '1' },
      { id: 'b', historyId: '1' },
    ],
    cache,
    fetchThread,
  })
  assert.deepEqual(
    first.map((item) => item.subject),
    ['First', 'Second'],
  )
  assert.deepEqual(fetched, ['a', 'b'])

  fetched.length = 0
  subjects.b = 'Second, updated'
  history.b = '2'
  const second = await summarizeListedThreads({
    accountKey: 'work',
    listed: [
      { id: 'a', historyId: '1' },
      { id: 'b', historyId: '2' },
    ],
    cache,
    fetchThread,
  })
  assert.deepEqual(fetched, ['b'])
  assert.deepEqual(
    second.map((item) => item.subject),
    ['First', 'Second, updated'],
  )

  fetched.length = 0
  await summarizeListedThreads({
    accountKey: 'personal',
    listed: [{ id: 'a', historyId: '1' }],
    cache,
    fetchThread,
  })
  assert.deepEqual(fetched, ['a'], 'the cache is scoped per account')
})

const message = (props: { from: string; to: string; cc?: string; sent?: boolean }) => ({
  id: props.from,
  threadId: 't',
  labelIds: props.sent ? ['SENT'] : ['INBOX'],
  payload: {
    headers: [
      { name: 'From', value: props.from },
      { name: 'To', value: props.to },
      ...(props.cc ? [{ name: 'Cc', value: props.cc }] : []),
      { name: 'Subject', value: 'Gift Letter' },
    ],
  },
})

const summarize = async (
  messages: ReturnType<typeof message>[],
  selfEmails: string[] = [],
) => {
  const [summary] = await summarizeListedThreads({
    accountKey: 'me',
    listed: [{ id: 't', historyId: '1' }],
    cache: new Map(),
    fetchThread: async () => ({ id: 't', historyId: '1', messages }),
    selfEmails,
  })
  return summary
}

const me = 'Jeremy <me@x.com>'
const mom = 'Jenny <jenny@x.com>'

test('a thread lists everyone but you, most recent first, and keeps the latest sender', async () => {
  const summary = await summarize([
    message({ from: me, to: mom, sent: true }),
    message({ from: mom, to: 'me@x.com', cc: 'Dad <dad@x.com>' }),
    message({ from: me, to: `${mom}, "Tenjo, Hayle" <hayle@x.com>`, sent: true }),
  ])
  // The photo follows the latest sender, you included.
  assert.equal(summary?.from, me)
  assert.deepEqual(summary?.participants, [
    mom,
    '"Tenjo, Hayle" <hayle@x.com>',
    'Dad <dad@x.com>',
  ])
})

test("the account's own address is left out even before you have sent", async () => {
  const summary = await summarize(
    [message({ from: mom, to: 'Jeremy <ME@x.com>, jenny@x.com' })],
    ['me@x.com'],
  )
  assert.equal(summary?.from, mom)
  // The named form wins over a bare address for the same person.
  assert.deepEqual(summary?.participants, [mom])
})

test('the inbox drops an archived conversation you replied to but keeps an unanswered one you started', async () => {
  const labelled = (id: string, labels: string[][]) => ({
    id,
    historyId: '1',
    messages: labels.map((labelIds, index) => ({
      id: `${id}-${index}`,
      threadId: id,
      labelIds,
      payload: { headers: [{ name: 'Subject', value: id }] },
    })),
  })
  const threads: Record<string, ReturnType<typeof labelled>> = {
    archived: labelled('archived', [
      ['CATEGORY_PERSONAL'],
      ['SENT'],
      ['CATEGORY_PERSONAL'],
    ]),
    started: labelled('started', [['SENT']]),
    answered: labelled('answered', [['SENT'], ['INBOX', 'UNREAD']]),
  }
  const listed = Object.keys(threads).map((id) => ({ id, historyId: '1' }))
  const fetchThread = async (id: string) => threads[id]!
  const cache: ThreadSummaryCache = new Map()

  const inbox = await summarizeListedThreads({
    accountKey: 'me',
    listed,
    cache,
    fetchThread,
    inboxOnly: true,
  })
  assert.deepEqual(
    inbox.map((item) => item.id),
    ['started', 'answered'],
  )

  const cachedInbox = await summarizeListedThreads({
    accountKey: 'me',
    listed,
    cache,
    fetchThread: async () => assert.fail('served from cache'),
    inboxOnly: true,
  })
  assert.deepEqual(
    cachedInbox.map((item) => item.id),
    ['started', 'answered'],
  )

  const sent = await summarizeListedThreads({
    accountKey: 'me',
    listed,
    cache,
    fetchThread,
  })
  assert.equal(sent.length, 3)

  // Archiving a thread you started has no INBOX label to remove; the local
  // record keeps it out, but not a thread Gmail has in the inbox.
  const afterArchive = await summarizeListedThreads({
    accountKey: 'me',
    listed,
    cache,
    fetchThread,
    inboxOnly: true,
    archivedSentIds: new Set(['started', 'answered']),
  })
  assert.deepEqual(
    afterArchive.map((item) => item.id),
    ['answered'],
  )
})

test('archived sent threads are recorded per account and cleared on unarchive', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ac-archived-sent-'))
  try {
    await Promise.all([
      setArchivedSentThread({ root, accountId: 'a', threadId: 't1', archived: true }),
      setArchivedSentThread({ root, accountId: 'a', threadId: 't2', archived: true }),
      setArchivedSentThread({ root, accountId: 'b', threadId: 't3', archived: true }),
    ])
    assert.deepEqual(
      [...(await readArchivedSentThreads({ root, accountId: 'a' }))],
      ['t1', 't2'],
    )
    await setArchivedSentThread({ root, accountId: 'a', threadId: 't1', archived: false })
    assert.deepEqual(
      [...(await readArchivedSentThreads({ root, accountId: 'a' }))],
      ['t2'],
    )
    assert.deepEqual(
      [...(await readArchivedSentThreads({ root, accountId: 'b' }))],
      ['t3'],
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a forgotten thread is read again even when the list reports its old historyId', async () => {
  const cache: ThreadSummaryCache = new Map()
  let labels = ['INBOX', 'CATEGORY_PERSONAL']
  let reads = 0
  const fetchThread = async (id: string) => {
    reads += 1
    return {
      id,
      historyId: '1',
      messages: [
        { id: 'm1', threadId: id, labelIds: labels, payload: { headers: [] } },
        { id: 'm2', threadId: id, labelIds: ['SENT'], payload: { headers: [] } },
      ],
    }
  }
  const listInbox = () =>
    summarizeListedThreads({
      accountKey: 'me',
      listed: [{ id: 't', historyId: '1' }],
      cache,
      fetchThread,
      inboxOnly: true,
    })

  assert.equal((await listInbox()).length, 1)
  labels = ['CATEGORY_PERSONAL']
  forgetThreadSummary({ accountKey: 'me', threadId: 't', cache })
  assert.deepEqual(await listInbox(), [])
  assert.equal(reads, 2)
})
