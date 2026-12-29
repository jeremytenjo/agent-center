import assert from 'node:assert/strict'
import test from 'node:test'

import { buildRawEmail } from '../src/modules/email/core/buildRawEmail/buildRawEmail'
import { resolveReplyRecipients } from '../src/modules/email/core/replyRecipients/replyRecipients'
import { formatForwardedEmail } from '../src/modules/email/ui/utils/formatForwardedEmail/formatForwardedEmail'
import type { EmailMessage } from '../src/schemas/email.schema'

const makeMessage = (
  props: Partial<EmailMessage> & { from: string; to: string },
): EmailMessage => ({
  id: props.id ?? 'msg-1',
  threadId: props.threadId ?? 'thread-1',
  from: props.from,
  to: props.to,
  ...(props.cc ? { cc: props.cc } : {}),
  ...(props.replyTo ? { replyTo: props.replyTo } : {}),
  subject: props.subject ?? 'TD Approval',
  date: props.date ?? 'Wed, 23 Dec 2026 17:13:00 -0500',
  snippet: props.snippet ?? '',
  body: props.body ?? '',
  labelIds: props.labelIds ?? ['INBOX'],
  attachments: props.attachments ?? [],
})

test('resolveReplyRecipients includes all non-self recipients in reply-all and only sender in reply', () => {
  const messages = [
    makeMessage({
      from: '"Squires, Levi (he/him/his)" <Levi.Squires@td.com>',
      to: 'Hayle Tenjo <hayle.catherine@gmail.com>, Jeremy Tenjo <tenjojeremy@gmail.com>',
      cc: 'Broker Team <team@td.com>',
    }),
  ]

  const replyAll = resolveReplyRecipients({
    messages,
    accountEmail: 'tenjojeremy@gmail.com',
    mode: 'reply-all',
  })
  assert.equal(replyAll.toHeader, '"Squires, Levi (he/him/his)" <Levi.Squires@td.com>')
  assert.equal(
    replyAll.ccHeader,
    'Hayle Tenjo <hayle.catherine@gmail.com>, Broker Team <team@td.com>',
  )
  assert.deepEqual(replyAll.recipientNames, [
    'Squires, Levi (he/him/his)',
    'Hayle Tenjo',
    'Broker Team',
  ])

  const replyOnly = resolveReplyRecipients({
    messages,
    accountEmail: 'tenjojeremy@gmail.com',
    mode: 'reply',
  })
  assert.equal(replyOnly.toHeader, '"Squires, Levi (he/him/his)" <Levi.Squires@td.com>')
  assert.equal(replyOnly.ccHeader, '')
  assert.deepEqual(replyOnly.recipientNames, ['Squires, Levi (he/him/his)'])
})

test('replies use Reply-To and retain the other recipients only for Reply all', () => {
  const messages = [
    makeMessage({
      from: 'Notifications <notify@example.com>',
      replyTo: 'Support <support@example.com>',
      to: 'alex@example.com',
      cc: 'Team <team@example.com>',
    }),
  ]
  const shared = { messages, accountEmail: 'alex@example.com' }
  const reply = resolveReplyRecipients({ ...shared, mode: 'reply' })
  const replyAll = resolveReplyRecipients({ ...shared, mode: 'reply-all' })
  assert.equal(reply.toHeader, 'Support <support@example.com>')
  assert.equal(reply.ccHeader, '')
  assert.equal(replyAll.toHeader, reply.toHeader)
  assert.equal(replyAll.ccHeader, 'Team <team@example.com>')
})

test('resolveReplyRecipients follows up cleanly when you sent the latest message', () => {
  const messages = [
    makeMessage({
      id: 'msg-1',
      from: 'Sam Lee <sam@acme.dev>',
      to: 'Alex Rivera <alex@acme.dev>',
      cc: 'Riley Park <riley@acme.dev>',
    }),
    makeMessage({
      id: 'msg-2',
      from: 'Alex Rivera <alex@acme.dev>',
      to: 'sam@acme.dev',
      cc: 'riley@acme.dev',
      labelIds: ['SENT'],
    }),
  ]

  const replyAll = resolveReplyRecipients({
    messages,
    accountEmail: 'alex@acme.dev',
    mode: 'reply-all',
  })
  assert.equal(replyAll.toHeader, 'Sam Lee <sam@acme.dev>')
  assert.equal(replyAll.ccHeader, 'Riley Park <riley@acme.dev>')
  assert.deepEqual(replyAll.recipientNames, ['Sam Lee', 'Riley Park'])

  const replyOnly = resolveReplyRecipients({
    messages,
    accountEmail: 'alex@acme.dev',
    mode: 'reply',
  })
  assert.equal(replyOnly.toHeader, 'Sam Lee <sam@acme.dev>')
  assert.equal(replyOnly.ccHeader, '')
  assert.deepEqual(replyOnly.recipientNames, ['Sam Lee'])
})

test('resolveReplyRecipients falls back to self for a note-to-self thread', () => {
  const messages = [
    makeMessage({
      from: 'Alex Rivera <alex@acme.dev>',
      to: 'Alex Rivera <alex@acme.dev>',
      labelIds: ['SENT'],
    }),
  ]

  const resolved = resolveReplyRecipients({
    messages,
    accountEmail: 'alex@acme.dev',
    mode: 'reply-all',
  })
  assert.equal(resolved.toHeader, 'Alex Rivera <alex@acme.dev>')
  assert.equal(resolved.ccHeader, '')
})

test('buildRawEmail includes Cc header when provided and omits it otherwise', () => {
  const withCc = buildRawEmail({
    to: 'Sam Lee <sam@acme.dev>',
    cc: 'Riley Park <riley@acme.dev>',
    subject: 'Re: Launch',
    body: 'Sounds good.',
  })
  assert.match(
    withCc.mime,
    /^To: Sam Lee <sam@acme\.dev>\r\nCc: Riley Park <riley@acme\.dev>\r\nSubject: Re: Launch/m,
  )

  const withoutCc = buildRawEmail({
    to: 'Sam Lee <sam@acme.dev>',
    subject: 'Re: Launch',
    body: 'Sounds good.',
  })
  assert.doesNotMatch(withoutCc.mime, /^Cc:/m)
})

test('buildRawEmail adds a Bcc header and keeps header injection out of it', () => {
  const { mime } = buildRawEmail({
    to: 'sam@acme.dev',
    cc: 'riley@acme.dev',
    bcc: 'jordan@acme.dev,\r\nX-Injected: yes',
    subject: 'Launch',
    body: 'Ship it.',
  })
  assert.match(
    mime,
    /^To: sam@acme\.dev\r\nCc: riley@acme\.dev\r\nBcc: jordan@acme\.dev, X-Injected: yes\r\nSubject: Launch/m,
  )
  assert.doesNotMatch(mime, /^X-Injected:/m)
  assert.doesNotMatch(
    buildRawEmail({ to: 'sam@acme.dev', subject: 'Hi', body: 'Hi' }).mime,
    /^Bcc:/m,
  )
})

test('formatForwardedEmail prefixes Fwd: once and includes forwarded headers and body', () => {
  const forwarded = formatForwardedEmail({
    messages: [
      makeMessage({
        from: 'Levi Squires <levi@td.com>',
        to: 'Hayle <hayle@gmail.com>',
        cc: 'Jeremy <jeremy@gmail.com>',
        subject: 'TD Approval',
        body: 'All financing has been approved.',
      }),
    ],
  })
  assert.equal(forwarded.subject, 'Fwd: TD Approval')
  assert.match(forwarded.body, /---------- Forwarded message ---------/)
  assert.match(forwarded.body, /From: Levi Squires <levi@td\.com>/)
  assert.match(forwarded.body, /Cc: Jeremy <jeremy@gmail\.com>/)
  assert.match(forwarded.body, /All financing has been approved\./)

  const alreadyForwarded = formatForwardedEmail({
    messages: [
      makeMessage({
        from: 'Levi Squires <levi@td.com>',
        to: 'Hayle <hayle@gmail.com>',
        subject: 'Fwd: TD Approval',
        body: 'Check this out.',
      }),
    ],
  })
  assert.equal(alreadyForwarded.subject, 'Fwd: TD Approval')
})
