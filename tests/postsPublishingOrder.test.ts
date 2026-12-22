import assert from 'node:assert/strict'
import test from 'node:test'

import { postDateKey } from '../src/modules/content/ui/ContentStudio/PostsHome/utils/calendarEvents/calendarEvents'
import { publishingOrder } from '../src/modules/content/ui/ContentStudio/PostsHome/utils/publishingOrder/publishingOrder'

const row = (props: { id: string; status: string }) => ({
  projectId: 'project-one',
  id: props.id,
  path: 'content/posts/' + props.id,
  title: props.id,
  featureId: null,
  type: 'article',
  status: props.status,
  updatedAt: null,
  media: [],
  hasContext: false,
  diagnostics: [],
  publications: [],
})

test('publishing order puts drafts first, the next scheduled post next and published posts last', () => {
  const dates = new Map(
    (
      [
        ['later', 'scheduled', '2027-01-20T09:00:00Z'],
        ['sooner', 'scheduled', '2026-12-23T09:00:00Z'],
        ['old', 'published', '2026-11-01T09:00:00Z'],
        ['recent', 'published', '2026-12-17T09:00:00Z'],
      ] as const
    ).map(([id, kind, at]) => [
      postDateKey({ projectId: 'project-one', id }),
      { kind, at: new Date(at) },
    ]),
  )
  const { rows } = publishingOrder({
    rows: [
      row({ id: 'old', status: 'published' }),
      row({ id: 'later', status: 'scheduled' }),
      row({ id: 'undated', status: 'scheduled' }),
      row({ id: 'archived', status: 'archived' }),
      row({ id: 'recent', status: 'published' }),
      row({ id: 'approved', status: 'approved' }),
      row({ id: 'sooner', status: 'scheduled' }),
      row({ id: 'first-draft', status: 'draft' }),
      row({ id: 'second-draft', status: 'draft' }),
    ],
    dates,
  })
  assert.deepEqual(
    rows.map((item) => item.id),
    [
      'first-draft',
      'second-draft',
      'approved',
      'sooner',
      'later',
      'undated',
      'recent',
      'old',
      'archived',
    ],
  )
})
