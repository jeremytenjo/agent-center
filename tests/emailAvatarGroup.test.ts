import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  EmailAvatarGroup,
  GROUP_AVATAR_MAX,
  GROUP_AVATAR_SIZE,
  GROUP_AVATAR_SLOTS,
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

const person = (index: number): string =>
  `Person${index} Last${index} <p${index}@example.com>`

test('a group thread clusters up to five avatars in one circle', () => {
  for (const count of [2, 3, 4, 5, 6, 12]) {
    const participants = Array.from({ length: count }, (_, index) => person(index))
    const html = renderToStaticMarkup(
      createElement(EmailAvatarGroup, {
        accountId: 'acct',
        people: threadAvatarPeople({ participants, from: participants[0]! }),
        contactPhotoEmails: new Set(['p1@example.com']),
      }),
    )
    const shown = Math.min(count, GROUP_AVATAR_MAX)
    assert.equal(html.match(/rounded-full font-semibold/g)?.length, shown, `${count}`)
    assert.match(html, new RegExp(`data-avatar-count="${shown}"`))
    // The latest sender is first and gets the largest spot.
    assert.match(html, /^<span[^>]*><span[^>]*width:(\d+(?:\.\d+)?)px[^>]*>P</)
    assert.match(html, /<img[^>]+p1%40example\.com|<img[^>]+p1@example\.com/)
    if (count > GROUP_AVATAR_MAX) assert.doesNotMatch(html, />P5</)
  }
})

test('every group layout keeps each avatar inside the circle with padding', () => {
  const radius = GROUP_AVATAR_SIZE / 2
  for (const [count, slots] of Object.entries(GROUP_AVATAR_SLOTS)) {
    assert.equal(slots.length, Number(count))
    slots.forEach((slot, index) => {
      const fromCenter = Math.hypot(slot.x - radius, slot.y - radius)
      const padding = radius - (fromCenter + slot.size / 2)
      assert.ok(padding >= 2.5, `${count}/${index} padding ${padding.toFixed(1)}px`)
      // Sizes never grow down the list: the latest sender is largest.
      if (index > 0) assert.ok(slot.size <= slots[index - 1]!.size, `${count}/${index}`)
      // Every avatar stays big enough to read an initial.
      assert.ok(slot.size >= 9, `${count}/${index} size`)
      for (const other of slots.slice(index + 1)) {
        const gap = Math.hypot(slot.x - other.x, slot.y - other.y)
        const overlap = (slot.size + other.size) / 2 - gap
        assert.ok(
          overlap <= 2,
          `${count}: avatars ${index} overlap ${overlap.toFixed(1)}px`,
        )
      }
    })
  }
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
