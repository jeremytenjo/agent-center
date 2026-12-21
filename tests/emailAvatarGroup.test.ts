import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  EmailAvatarGroup,
  threadAvatarPeople,
} from '../src/modules/email/ui/EmailAvatarGroup/EmailAvatarGroup'
import { getSenderInitials } from '../src/modules/email/ui/utils/messageFormatting/messageFormatting'

test('a thread avatar shows everyone but you, latest sender first', () => {
  assert.deepEqual(
    threadAvatarPeople({
      participants: [
        'Hayle Moss <hayle@example.com>',
        'Todd Lee <todd@example.com>',
        'Laurie Day <laurie@example.com>',
      ],
      from: 'Todd Lee <todd@example.com>',
    }).map((person) => person.name),
    ['Todd Lee', 'Hayle Moss', 'Laurie Day'],
  )
})

test('a thread with only your messages shows its sender', () => {
  assert.deepEqual(
    threadAvatarPeople({ participants: [], from: 'Me <me@example.com>' }),
    [{ name: 'Me', email: 'me@example.com' }],
  )
})

test('a group thread clusters up to three avatars in one circle', () => {
  const people = threadAvatarPeople({
    participants: [
      'Todd Lee <todd@example.com>',
      'Hayle Moss <hayle@example.com>',
      'Laurie Day <laurie@example.com>',
      'Sam Ortiz <sam@example.com>',
    ],
    from: 'Todd Lee <todd@example.com>',
  })
  const html = renderToStaticMarkup(
    createElement(EmailAvatarGroup, {
      accountId: 'acct',
      people,
      contactPhotoEmails: new Set(['hayle@example.com']),
    }),
  )
  assert.equal(html.match(/rounded-full font-semibold/g)?.length, 3)
  assert.match(html, />T</)
  assert.match(html, /size-4\.5/)
  assert.doesNotMatch(html, /size-10[^"]*absolute|absolute[^"]*size-6/)
  assert.match(html, /<img[^>]+hayle%40example\.com|<img[^>]+hayle@example\.com/)
  assert.doesNotMatch(html, />SO</)
})

test('a one-to-one thread keeps a single large avatar', () => {
  const html = renderToStaticMarkup(
    createElement(EmailAvatarGroup, {
      accountId: 'acct',
      people: threadAvatarPeople({
        participants: ['Todd Lee <todd@example.com>'],
        from: 'Todd Lee <todd@example.com>',
      }),
    }),
  )
  assert.equal(html.match(/rounded-full font-semibold/g)?.length, 1)
  assert.match(html, /size-10/)
})

test('initials skip brackets and read last-name-first names', () => {
  assert.equal(getSenderInitials({ name: 'Squires, Levi (Mortgage)' }).initials, 'LS')
  assert.equal(getSenderInitials({ name: 'Squires, Levi (Mortg' }).initials, 'LS')
  assert.equal(getSenderInitials({ name: 'Hayle Tenjo' }).initials, 'HT')
  assert.equal(getSenderInitials({ name: 'support [bot]' }).initials, 'SU')
  assert.equal(getSenderInitials({ name: '(none)' }).initials, '?')
})
