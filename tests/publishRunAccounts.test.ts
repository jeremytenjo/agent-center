import assert from 'node:assert/strict'
import test from 'node:test'
import type { PublishingAccount } from '../src/modules/content/core/publishing/publishingAdapters/publishingAdapters'
import { publishRunAccounts } from '../src/modules/content/core/publishing/publishRunAccounts/publishRunAccounts'

const account = (
  id: string,
  destination: string,
  extra: Partial<PublishingAccount> = {},
): PublishingAccount => ({
  id,
  destination,
  externalId: `browser:${id}`,
  displayName: '@' + id,
  username: id,
  mode: 'browser',
  permissions: ['browser'],
  capabilities: [],
  checkedAt: 0,
  connected: true,
  ...extra,
})

const now = new Date('2027-01-01T14:01:00.000Z')
const x = account('x-1', 'x')
const devTo = account('dev-1', 'dev-to')
const bluesky = account('bsky-1', 'bluesky')
const portfolio = account('site', 'portfolio', { mode: 'local', path: '/site' })

test('a run adds every linked agent-run account the post is not yet published to', () => {
  const { accounts, dueSends } = publishRunAccounts({
    queued: [x],
    linked: [x, devTo, bluesky, portfolio],
    publications: [],
    schedule: [
      { destination: 'x', scheduledAt: '2027-01-01T14:00:00.000Z' },
      { destination: 'dev-to', scheduledAt: '2027-01-01T14:00:00.000Z' },
    ],
    now,
  })
  assert.deepEqual(
    accounts.map((item) => item.id),
    ['x-1', 'dev-1', 'bsky-1', 'site'],
  )
  // The past dev.to send the run now covers leaves the post's schedule.
  assert.deepEqual(dueSends, [
    { destination: 'dev-to', scheduledAt: '2027-01-01T14:00:00.000Z' },
  ])
})

test('a run leaves out published, later-planned, disconnected and API accounts', () => {
  const { accounts, dueSends } = publishRunAccounts({
    queued: [x],
    linked: [
      x,
      devTo,
      bluesky,
      account('gone', 'threads', { connected: false }),
      account('api', 'linkedin', { mode: 'api' }),
    ],
    publications: [
      {
        destination: 'bluesky',
        status: 'published',
        publishedAt: '2026-12-31T14:00:00.000Z',
      } as never,
    ],
    schedule: [{ destination: 'dev-to', scheduledAt: '2027-01-02T14:00:00.000Z' }],
    now,
  })
  assert.deepEqual(
    accounts.map((item) => item.id),
    ['x-1'],
  )
  assert.deepEqual(dueSends, [])
})
