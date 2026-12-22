import assert from 'node:assert/strict'
import test from 'node:test'

import {
  calendarEvents,
  dayKey,
  monthWeeks,
  postDateKey,
  postDates,
} from '../src/modules/content/ui/ContentStudio/PostsHome/utils/calendarEvents/calendarEvents'

const row = (props: {
  id: string
  title: string
  publications?: {
    destination: string
    status: 'draft' | 'scheduled' | 'published' | 'withdrawn'
    scheduledAt?: string
    publishedAt?: string
  }[]
}) => ({
  projectId: 'project-one',
  id: props.id,
  path: 'content/posts/' + props.id,
  title: props.title,
  featureId: null,
  type: 'article',
  status: 'published',
  updatedAt: null,
  media: [],
  hasContext: false,
  diagnostics: [],
  publications: props.publications ?? [],
})

test('published destinations land on their publication time, one event per post and day', () => {
  const { events } = calendarEvents({
    rows: [
      row({
        id: 'live',
        title: 'Live post',
        publications: [
          {
            destination: 'x',
            status: 'published',
            publishedAt: new Date(2026, 11, 3, 15).toISOString(),
          },
          {
            destination: 'linkedin',
            status: 'published',
            publishedAt: new Date(2026, 11, 3, 9).toISOString(),
          },
          { destination: 'blog', status: 'draft' },
          { destination: 'bluesky', status: 'withdrawn' },
        ],
      }),
    ],
    jobs: [],
  })
  assert.equal(events.length, 1)
  assert.equal(events[0]!.kind, 'published')
  assert.equal(events[0]!.title, 'Live post')
  assert.deepEqual(events[0]!.destinations, ['linkedin', 'x'])
  assert.equal(events[0]!.at.getHours(), 9)
})

test('pending publishing jobs are scheduled; settled ones are left off', () => {
  const due = new Date(2026, 11, 24, 10)
  const { events } = calendarEvents({
    rows: [row({ id: 'soon', title: 'Holiday post' })],
    jobs: [
      {
        projectId: 'project-one',
        contentId: 'soon',
        title: 'Old title',
        destination: 'x',
        status: 'scheduled',
        scheduledAt: due.toISOString(),
        dueAt: due.getTime(),
      },
      {
        projectId: 'project-one',
        contentId: 'soon',
        destination: 'linkedin',
        status: 'cancelled',
        dueAt: due.getTime(),
      },
      {
        projectId: 'project-one',
        contentId: 'elsewhere',
        title: 'Not in the list',
        destination: 'x',
        status: 'ready',
        dueAt: due.getTime(),
      },
    ],
  })
  assert.deepEqual(
    events.map((event) => [event.kind, event.id, event.title, event.destinations]),
    [
      // The list's title wins over the one frozen in the job.
      ['scheduled', 'soon', 'Holiday post', ['x']],
      ['scheduled', 'elsewhere', 'Not in the list', ['x']],
    ],
  )
  assert.equal(dayKey({ date: events[0]!.at }), '2026-12-24')
})

test('a month spans whole weeks from Sunday', () => {
  // December 2026 starts on a Tuesday and ends on a Thursday.
  const { weeks } = monthWeeks({ month: new Date(2026, 11, 1) })
  assert.equal(weeks.length, 5)
  assert.ok(weeks.every((week) => week.length === 7))
  assert.equal(dayKey({ date: weeks[0]![0]! }), '2026-11-29')
  assert.equal(dayKey({ date: weeks[4]![6]! }), '2027-01-02')
  // February 2026 starts on Sunday and fills exactly four weeks.
  assert.equal(monthWeeks({ month: new Date(2026, 1, 1) }).weeks.length, 4)
})

test('post dates show the next scheduled send of a scheduled post and the latest publication otherwise', () => {
  const event = (props: { id: string; kind: 'scheduled' | 'published'; at: string }) => ({
    key: props.id + props.kind + props.at,
    kind: props.kind,
    projectId: 'project-one',
    id: props.id,
    title: props.id,
    at: new Date(props.at),
    destinations: ['x'],
  })
  const { dates } = postDates({
    events: [
      event({ id: 'mixed', kind: 'published', at: '2026-12-01T10:00:00Z' }),
      event({ id: 'mixed', kind: 'scheduled', at: '2026-12-30T10:00:00Z' }),
      event({ id: 'mixed', kind: 'scheduled', at: '2026-12-24T10:00:00Z' }),
      event({ id: 'live', kind: 'published', at: '2026-12-01T10:00:00Z' }),
      event({ id: 'live', kind: 'published', at: '2026-12-05T10:00:00Z' }),
      event({ id: 'live', kind: 'scheduled', at: '2026-12-24T10:00:00Z' }),
      event({ id: 'queued', kind: 'scheduled', at: '2026-12-26T10:00:00Z' }),
    ],
    statuses: new Map([
      [postDateKey({ projectId: 'project-one', id: 'mixed' }), 'scheduled'],
      [postDateKey({ projectId: 'project-one', id: 'live' }), 'published'],
      [postDateKey({ projectId: 'project-one', id: 'queued' }), 'approved'],
    ]),
  })
  const at = (id: string) => dates.get(postDateKey({ projectId: 'project-one', id }))
  assert.deepEqual(at('mixed'), {
    kind: 'scheduled',
    at: new Date('2026-12-24T10:00:00Z'),
  })
  assert.deepEqual(at('live'), {
    kind: 'published',
    at: new Date('2026-12-05T10:00:00Z'),
  })
  assert.deepEqual(at('queued'), {
    kind: 'scheduled',
    at: new Date('2026-12-26T10:00:00Z'),
  })
  assert.equal(at('none'), undefined)
})
