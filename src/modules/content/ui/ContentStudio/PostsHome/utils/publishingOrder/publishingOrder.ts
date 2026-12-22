import type { StudioList } from '../../../studioApi'
import { postDateKey, type postDates } from '../calendarEvents/calendarEvents'

type Row = StudioList['entries'][number]
type PostDates = ReturnType<typeof postDates>['dates']

/** Where each status sits: work in progress first, then what is queued, then what shipped. */
const ranks: Record<string, number> = {
  draft: 0,
  'in-review': 1,
  approved: 2,
  scheduled: 3,
  published: 4,
  archived: 5,
}

/**
 * Posts in publishing order: drafts first, then posts in review and approved,
 * then scheduled posts with the next send first, then published posts with the
 * most recent first, then archived ones. Ties keep the order they came in.
 */
export function publishingOrder(props: { rows: Row[]; dates: PostDates }) {
  const time = (row: Row) => {
    if (!row.id) return undefined
    return props.dates
      .get(postDateKey({ projectId: row.projectId, id: row.id }))
      ?.at.getTime()
  }
  const rank = (row: Row) => ranks[row.status ?? ''] ?? Object.keys(ranks).length
  const rows = [...props.rows].sort((a, b) => {
    const byRank = rank(a) - rank(b)
    if (byRank || (a.status !== 'scheduled' && a.status !== 'published')) return byRank
    const [first, second] = [time(a), time(b)]
    // Posts without a date go after the dated ones of their status.
    if (first === undefined || second === undefined)
      return (first === undefined ? 1 : 0) - (second === undefined ? 1 : 0)
    return a.status === 'scheduled' ? first - second : second - first
  })
  return { rows }
}
