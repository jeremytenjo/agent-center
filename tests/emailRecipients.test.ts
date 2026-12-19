import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import {
  contactSearchFailure,
  mergeEmailContacts,
  PeopleApiError,
  toEmailContacts,
} from '../src/modules/email/core/emailContacts/emailContacts'

import {
  applyEmailRecipient,
  collectEmailRecipients,
  normalizeRecipientList,
  splitAddressList,
  suggestEmailRecipients,
} from '../src/modules/email/ui/utils/emailRecipients/emailRecipients'
import type { EmailThreadSummary } from '../src/schemas/email.schema'

const thread = (props: {
  id: string
  from: string
  to: string
  date: string
}): EmailThreadSummary => ({
  ...props,
  subject: 'Subject',
  snippet: '',
  messageCount: 1,
  unread: false,
  starred: false,
  labelIds: [],
})

test('splitAddressList keeps commas inside quoted names', () => {
  assert.deepEqual(
    splitAddressList({ value: '"Lee, Sam" <sam@acme.dev>, taylor@gmail.com;' }).parts,
    ['"Lee, Sam" <sam@acme.dev>', 'taylor@gmail.com'],
  )
})

test('collectEmailRecipients dedupes, drops the account and ranks by frequency then recency', () => {
  const { recipients } = collectEmailRecipients({
    threads: [
      thread({
        id: '1',
        from: 'Me <ME@gmail.com>',
        to: 'Sam Lee <sam@acme.dev>, taylor@gmail.com',
        date: 'Fri, 18 Dec 2026 12:00:00 +0000',
      }),
      thread({
        id: '2',
        from: 'sam@acme.dev',
        to: 'me@gmail.com',
        date: 'Thu, 17 Dec 2026 12:00:00 +0000',
      }),
      thread({
        id: '3',
        from: 'Robin <robin@example.com>',
        to: 'me@gmail.com',
        date: 'Sat, 19 Dec 2026 12:00:00 +0000',
      }),
    ],
    excludeEmails: ['me@gmail.com'],
  })
  assert.deepEqual(recipients, [
    { email: 'sam@acme.dev', name: 'Sam Lee' },
    { email: 'robin@example.com', name: 'Robin' },
    { email: 'taylor@gmail.com', name: '' },
  ])
})

test('suggestEmailRecipients matches the token after the last comma and skips chosen addresses', () => {
  const recipients = [
    { email: 'sam@acme.dev', name: 'Sam Lee' },
    { email: 'lee.robin@example.com', name: '' },
    { email: 'taylor@gmail.com', name: 'Taylor' },
  ]
  assert.deepEqual(
    suggestEmailRecipients({ value: 'lee', recipients }).suggestions.map(
      (item) => item.email,
    ),
    ['sam@acme.dev', 'lee.robin@example.com'],
  )
  assert.deepEqual(
    suggestEmailRecipients({ value: 'sam@acme.dev, lee', recipients }).suggestions.map(
      (item) => item.email,
    ),
    ['lee.robin@example.com'],
  )
  assert.deepEqual(
    suggestEmailRecipients({ value: 'sam@acme.dev, ', recipients }).suggestions,
    [],
  )
})

test('applyEmailRecipient replaces the typed token and normalizeRecipientList trims separators', () => {
  const first = applyEmailRecipient({ value: 'ta', email: 'taylor@gmail.com' }).value
  assert.equal(first, 'taylor@gmail.com, ')
  const second = applyEmailRecipient({ value: `${first}sa`, email: 'sam@acme.dev' }).value
  assert.equal(second, 'taylor@gmail.com, sam@acme.dev, ')
  assert.equal(
    normalizeRecipientList({ value: second }).value,
    'taylor@gmail.com, sam@acme.dev',
  )
})

test('suggestEmailRecipients puts Google contacts after prefix matches and dedupes them', () => {
  const recipients = [
    { email: 'sam@acme.dev', name: 'Sam Lee' },
    { email: 'pat.sampson@example.com', name: '' },
  ]
  const searched = [
    { email: 'samira@contacts.dev', name: 'Samira' },
    { email: 'sam@acme.dev', name: 'Sam Lee' },
  ]
  assert.deepEqual(
    suggestEmailRecipients({ value: 'sam', recipients, searched }).suggestions.map(
      (item) => item.email,
    ),
    ['sam@acme.dev', 'samira@contacts.dev', 'pat.sampson@example.com'],
  )
})

test('toEmailContacts flattens every address, mergeEmailContacts keeps the first and drops the account', () => {
  const saved = toEmailContacts({
    response: {
      results: [
        {
          person: {
            names: [{ displayName: 'Robin Park' }],
            emailAddresses: [{ value: 'Robin@Work.dev' }, { value: 'robin@home.dev' }],
          },
        },
        { person: { emailAddresses: [{ value: 'not-an-address' }] } },
      ],
    },
  }).contacts
  assert.deepEqual(saved, [
    { email: 'robin@work.dev', name: 'Robin Park' },
    { email: 'robin@home.dev', name: 'Robin Park' },
  ])
  const other = toEmailContacts({
    response: {
      results: [
        { person: { emailAddresses: [{ value: 'robin@work.dev' }] } },
        { person: { emailAddresses: [{ value: 'me@gmail.com' }] } },
      ],
    },
  }).contacts
  assert.deepEqual(
    mergeEmailContacts({
      lists: [saved, other],
      excludeEmails: ['ME@gmail.com'],
      limit: 8,
    }).contacts,
    saved,
  )
})

test('contactSearchFailure tells a missing scope from a disabled People API', () => {
  assert.equal(
    contactSearchFailure({
      error: new PeopleApiError({
        status: 403,
        body: '{"error":{"status":"PERMISSION_DENIED","details":[{"reason":"ACCESS_TOKEN_SCOPE_INSUFFICIENT"}]}}',
      }),
    }).status,
    'reconnect',
  )
  assert.equal(
    contactSearchFailure({
      error: new PeopleApiError({
        status: 403,
        body: '{"error":{"status":"PERMISSION_DENIED","message":"People API has not been used in project 1 before or it is disabled.","details":[{"reason":"SERVICE_DISABLED"}]}}',
      }),
    }).status,
    'enable-api',
  )
  assert.equal(
    contactSearchFailure({ error: new Error('spawn gws ENOENT') }).status,
    'unavailable',
  )
})
