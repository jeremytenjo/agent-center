import assert from 'node:assert/strict'
import test from 'node:test'

import { plannedSends } from '../src/modules/content/core/publishing/plannedSends/plannedSends'
import { POST_VIDEO_REQUIRED } from '../src/modules/content/core/publishing/postVideo/postVideo'
import type { PublishingCatalog } from '../src/modules/content/ui/ContentStudio/Publishing/publishingApi'

const later = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()
const account = (id: string, destination: string) =>
  ({ id, destination, connected: true, displayName: '@' + id.slice(-1) }) as never
const catalog = {
  destinations: [
    { id: 'x', label: 'X', api: true, capabilities: ['video', 'images'] },
    { id: 'linkedin', label: 'LinkedIn', api: true, capabilities: ['images'] },
    { id: 'manual', label: 'Manual export', api: false, capabilities: [] },
  ],
  accounts: [
    account('00000000-0000-4000-8000-000000000001', 'x'),
    account('00000000-0000-4000-8000-000000000002', 'linkedin'),
    account('00000000-0000-4000-8000-000000000003', 'linkedin'),
  ],
} as unknown as PublishingCatalog
const posts = [
  {
    id: 'post-one',
    title: 'Faster builds',
    media: [
      { name: 'demo.mp4', size: 1, lfsPointer: false },
      { name: 'cover.png', size: 1, lfsPointer: false },
    ],
  },
]

test('planned sends pick the only account, the attachments each destination takes, and sort by time', () => {
  const { sends } = plannedSends({
    projectId: 'project',
    items: [
      { contentId: 'post-one', destination: 'x', scheduledAt: later(3) },
      { contentId: 'post-one', destination: 'linkedin', scheduledAt: later(1) },
    ],
    catalog,
    posts,
    chosen: { linkedin: '00000000-0000-4000-8000-000000000003' },
    options: () => ({ remembered: true }),
  })
  assert.deepEqual(
    sends.map((send) => send.destination),
    ['linkedin', 'x'],
  )
  assert.equal(sends[0]!.selection?.accountId, '00000000-0000-4000-8000-000000000003')
  assert.deepEqual(sends[0]!.selection?.media, ['cover.png'])
  assert.deepEqual(sends[1]!.selection?.media, ['demo.mp4', 'cover.png'])
  assert.deepEqual(sends[1]!.selection?.options, { remembered: true })
})

test('planned sends explain what blocks them instead of guessing', () => {
  const { sends } = plannedSends({
    projectId: 'project',
    items: [
      { contentId: 'post-one', destination: 'linkedin', scheduledAt: later(1) },
      { contentId: 'missing', destination: 'x', scheduledAt: later(1) },
      { contentId: 'post-one', destination: 'manual', scheduledAt: later(1) },
      { contentId: 'post-one', destination: 'x', scheduledAt: later(-1) },
    ],
    catalog,
    posts,
    chosen: {},
    options: () => ({}),
  })
  assert.deepEqual(
    sends.map((send) => send.problem),
    [
      'This time has already passed.',
      'Choose an account.',
      'This post no longer exists.',
      'This destination cannot be scheduled.',
    ],
  )
  assert.ok(sends.every((send) => !send.selection))
})

test('planned sends refuse a post without a video', () => {
  const { sends } = plannedSends({
    projectId: 'project',
    items: [{ contentId: 'text-only', destination: 'x', scheduledAt: later(1) }],
    catalog,
    posts: [
      {
        id: 'text-only',
        title: 'No video yet',
        media: [{ name: 'cover.png', lfsPointer: false }],
      },
    ],
    chosen: {},
    options: () => ({}),
  })
  assert.equal(sends[0]!.problem, POST_VIDEO_REQUIRED)
  assert.equal(sends[0]!.selection, undefined)
})
