import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import {
  emailBodyText,
  parseModelJson,
  runEmailAgentSearch,
  threadBodyText,
} from '../src/modules/email/core/emailAgentSearch/emailAgentSearch'
import type { EmailMessage, EmailThreadSummary } from '../src/schemas/email.schema'
import { z } from 'zod'

const thread = (id: string, subject: string, from = 'Landlord <rent@elgin.ca>') =>
  ({
    id,
    subject,
    snippet: `${subject} snippet`,
    from,
    to: 'alex@gmail.com',
    date: 'Tue, 10 Mar 2026 09:00:00 +0000',
    messageCount: 1,
    unread: false,
    starred: false,
    labelIds: [],
  }) satisfies EmailThreadSummary

const now = new Date('2026-12-19T12:00:00Z')

test('parses the first JSON object from fenced or chatty model replies', () => {
  const schema = z.object({ queries: z.array(z.string()) })
  assert.deepEqual(
    parseModelJson({ text: 'Sure!\n```json\n{"queries":["a"]}\n```', schema }).value,
    { queries: ['a'] },
  )
  assert.deepEqual(parseModelJson({ text: 'x {"queries":["b"]} y', schema }).value, {
    queries: ['b'],
  })
  assert.equal(parseModelJson({ text: 'no json here', schema }).value, null)
  assert.equal(parseModelJson({ text: '{"queries": 3}', schema }).value, null)
})

test('plans Gmail queries, runs them on the account, and keeps only picked threads it returned', async () => {
  const prompts: string[] = []
  const listed: string[] = []
  const result = await runEmailAgentSearch({
    request: 'the lease my landlord sent in the spring',
    accountEmail: 'alex@gmail.com',
    now,
    runPrompt: async ({ prompt }) => {
      prompts.push(prompt)
      if (prompts.length === 1)
        return {
          text: '{"queries": ["from:elgin.ca lease after:2026/03/01", "lease has:attachment", "from:elgin.ca lease after:2026/03/01"]}',
        }
      return {
        text: JSON.stringify({
          summary: 'Your lease from Elgin Realty arrived on Mar 10.',
          matches: [
            { id: 'lease-1', reason: 'Lease PDF from your landlord in March.' },
            { id: 'invented', reason: 'Not a real thread.' },
            { id: 'lease-1', reason: 'Duplicate.' },
          ],
        }),
      }
    },
    listThreads: async ({ query }) => {
      listed.push(query)
      return query.startsWith('from:')
        ? {
            threads: [
              thread('lease-1', 'Signed lease'),
              thread('notice-1', 'Rent notice'),
            ],
          }
        : { threads: [thread('lease-1', 'Signed lease')] }
    },
  })

  assert.deepEqual(listed, [
    'from:elgin.ca lease after:2026/03/01',
    'lease has:attachment',
  ])
  assert.match(prompts[0]!, /Today is 2026-12-19/)
  assert.match(prompts[0]!, /alex@gmail\.com/)
  assert.match(prompts[1]!, /<untrusted_threads>/)
  assert.match(prompts[1]!, /notice-1/)
  assert.deepEqual(result, {
    summary: 'Your lease from Elgin Realty arrived on Mar 10.',
    queries: ['from:elgin.ca lease after:2026/03/01', 'lease has:attachment'],
    threads: [
      {
        ...thread('lease-1', 'Signed lease'),
        reason: 'Lease PDF from your landlord in March.',
      },
    ],
  })
})

test('broadens the search once when nothing fits, then stops', async () => {
  let picks = 0
  const listed: string[] = []
  const result = await runEmailAgentSearch({
    request: 'flight to lisbon',
    now,
    runPrompt: async ({ prompt }) => {
      if (prompt.includes('Gmail search queries'))
        return { text: '{"queries":["lisbon flight"]}' }
      picks += 1
      return picks === 1
        ? {
            text: '{"summary":"Nothing yet.","matches":[],"retryQueries":["lisbon","lisbon flight"]}',
          }
        : {
            text: '{"summary":"Your TAP booking to Lisbon.","matches":[{"id":"tap-1","reason":"Booking confirmation."}],"retryQueries":["never run"]}',
          }
    },
    listThreads: async ({ query }) => {
      listed.push(query)
      return query === 'lisbon'
        ? { threads: [thread('tap-1', 'Booking confirmed', 'TAP <no-reply@flytap.com>')] }
        : { threads: [thread('other-1', 'Weekend plans')] }
    },
  })
  assert.equal(picks, 2)
  assert.deepEqual(listed, ['lisbon flight', 'lisbon'])
  assert.deepEqual(result.queries, ['lisbon flight', 'lisbon'])
  assert.deepEqual(
    result.threads.map((item) => item.id),
    ['tap-1'],
  )
})

test('falls back to the request as a query and answers plainly when nothing is found', async () => {
  const listed: string[] = []
  let calls = 0
  const result = await runEmailAgentSearch({
    request: 'that thing from "bob"',
    now,
    runPrompt: async () => {
      calls += 1
      return { text: 'I cannot help with that.' }
    },
    listThreads: async ({ query }) => {
      listed.push(query)
      return { threads: [] }
    },
  })
  assert.equal(calls, 1)
  assert.deepEqual(listed, ['that thing from "bob"', 'that thing from bob'])
  assert.deepEqual(result, {
    summary: "I couldn't find an email that matches.",
    queries: listed,
    threads: [],
  })
})

const message = (props: Partial<EmailMessage> & { body: string }): EmailMessage => ({
  id: props.id ?? 'm1',
  threadId: props.threadId ?? 't1',
  from: props.from ?? 'Landlord <rent@elgin.ca>',
  to: 'alex@gmail.com',
  subject: 'Lease',
  date: props.date ?? 'Tue, 10 Mar 2026 09:00:00 +0000',
  snippet: '',
  labelIds: [],
  attachments: props.attachments ?? [],
  ...props,
})

test('turns message bodies into bounded plain text without quoted replies or markup', () => {
  assert.equal(
    emailBodyText({
      message: message({
        body: '',
        html: '<style>p{color:red}</style><p>Deposit:&nbsp;<b>$3,000</b></p><p>Due Jan 1 &amp; on time</p>',
      }),
    }).text,
    'Deposit: $3,000 \n Due Jan 1 & on time',
  )
  assert.equal(
    emailBodyText({
      message: message({ body: 'Thanks!\n\n\n\n> On Mon you wrote:\n> old text' }),
    }).text,
    'Thanks!',
  )
  const { text } = threadBodyText({
    messages: [
      message({ id: 'a', body: 'first' }),
      message({ id: 'b', body: 'second' }),
      message({ id: 'c', body: 'third' }),
      message({ id: 'd', body: 'fourth' }),
      message({
        id: 'e',
        body: 'x'.repeat(10_000),
        attachments: [{ filename: 'lease.pdf', mimeType: 'application/pdf', size: 1 }],
      }),
    ],
  })
  assert.ok(!text.includes('first'))
  assert.match(text, /second/)
  assert.match(text, /Attachments: lease\.pdf/)
  assert.ok(text.length <= 6000)
})

test('reads full bodies of the top candidates so the agent can match and answer from them', async () => {
  const read: string[] = []
  const prompts: string[] = []
  const many = Array.from({ length: 20 }, (_, index) =>
    thread(`t-${index}`, `Mail ${index}`),
  )
  const result = await runEmailAgentSearch({
    request: 'how much is the deposit for the house?',
    now,
    runPrompt: async ({ prompt }) => {
      prompts.push(prompt)
      if (prompts.length === 1) return { text: '{"queries":["deposit"]}' }
      return {
        text: '{"summary":"The deposit is $3,000, due Jan 1.","matches":[{"id":"t-3","reason":"Says the deposit is $3,000."}]}',
      }
    },
    listThreads: async () => ({ threads: many }),
    readThread: async ({ threadId }) => {
      read.push(threadId)
      if (threadId === 't-5') throw new Error('Gmail hiccup')
      return {
        messages: [
          message({
            threadId,
            body: threadId === 't-3' ? 'The deposit is $3,000, due Jan 1.' : 'Unrelated.',
          }),
        ],
      }
    },
  })

  assert.equal(read.length, 12)
  assert.deepEqual(
    [...read].sort(),
    many
      .slice(0, 12)
      .map((item) => item.id)
      .sort(),
  )
  const pick = prompts[1]!
  assert.match(pick, /The deposit is \$3,000, due Jan 1\./)
  assert.match(pick, /"id":"t-15"[^}]*"snippet"/)
  assert.match(pick, /"id":"t-5"[^}]*"snippet"/)
  assert.match(pick, /Never repeat passwords/)
  assert.equal(result.summary, 'The deposit is $3,000, due Jan 1.')
  assert.deepEqual(
    result.threads.map((item) => item.id),
    ['t-3'],
  )
})
