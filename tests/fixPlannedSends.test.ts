import assert from 'node:assert/strict'
import test from 'node:test'
import type { PlannedSend } from '../src/modules/content/core/publishing/plannedSends/plannedSends'
import { fixPlannedSendsPrompt } from '../src/modules/content/ui/ContentStudio/PostsHome/fixPlannedSend/fixPlannedSend'

const send = (id: string, title: string) =>
  ({
    key: id,
    contentId: id,
    title,
    destination: 'devto',
    destinationLabel: 'DEV (dev.to)',
    account: { displayName: '@writer' },
    scheduledAt: '2027-01-01T14:00:00.000Z',
    timeZone: 'America/Toronto',
  }) as unknown as PlannedSend

test('one Fix all prompt lists every blocked send with its problem', () => {
  const prompt = fixPlannedSendsPrompt({
    blocked: [
      { send: send('a', 'First post'), problem: 'This time has already passed.' },
      { send: send('b', 'Second post'), problem: 'Choose an account.' },
    ],
  })
  assert.match(prompt, /^Fix all 2 blocked planned sends/)
  assert.match(prompt, /"First post" \(id: a\)/)
  assert.match(prompt, /"Second post" \(id: b\)/)
  assert.match(prompt, /Problem: This time has already passed\./)
  assert.match(prompt, /Problem: Choose an account\./)
  assert.match(prompt, /DEV \(dev\.to\) \(devto, @writer\)/)
})

test('a single blocked send gets a singular prompt', () => {
  const prompt = fixPlannedSendsPrompt({
    blocked: [{ send: send('a', 'First post'), problem: 'Expired token.' }],
  })
  assert.match(prompt, /^Fix the blocked planned send/)
})
