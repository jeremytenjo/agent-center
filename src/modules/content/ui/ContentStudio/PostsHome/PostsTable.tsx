import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../../components/ui/table'
import { cn } from '../../../../../lib/utils'
import type { StudioList } from '../studioApi'
import { postStatus } from './utils/postStatus/postStatus'
import { PostChatMarker, type PostChats } from './PostChatMarker'
import {
  postDateKey,
  postDates,
  type CalendarEvent,
} from './utils/calendarEvents/calendarEvents'
import { publishingOrder } from './utils/publishingOrder/publishingOrder'

export type PostRow = StudioList['entries'][number]

export function PostsTable(props: {
  rows: PostRow[]
  /** Calendar events of these posts; the table shows one date per post. */
  events: CalendarEvent[]
  /** Reorder the rows by publishing order instead of keeping the server's order. */
  publishingOrder?: boolean
  chats: PostChats
  onOpen: (row: PostRow & { id: string }) => void
  onOpenFile?: (path: string) => void
}) {
  const { dates } = postDates({
    events: props.events,
    statuses: new Map(
      props.rows.flatMap((row) =>
        row.id
          ? [[postDateKey({ projectId: row.projectId, id: row.id }), row.status]]
          : [],
      ),
    ),
  })
  const rows = props.publishingOrder
    ? publishingOrder({ rows: props.rows, dates }).rows
    : props.rows
  return (
    <div className='overflow-hidden rounded-xl border bg-card'>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className='w-full'>Title</TableHead>
            <TableHead className='pr-8'>Updated</TableHead>
            <TableHead className='pr-8 whitespace-nowrap'>
              Published / Scheduled
            </TableHead>
            <TableHead className='pr-4'>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const id = row.id
            const status = postStatus({ status: row.status })
            const date = id
              ? dates.get(postDateKey({ projectId: row.projectId, id }))
              : undefined
            return (
              <TableRow
                key={row.projectId + row.path}
                // The whole row opens the post; the title button keeps it
                // reachable by keyboard and its click bubbles here.
                className={cn(id && 'cursor-pointer')}
                onClick={id ? () => props.onOpen({ ...row, id }) : undefined}
              >
                <TableCell className='whitespace-normal'>
                  <div className='flex items-center gap-2'>
                    {id ? (
                      <Button
                        data-search-result
                        size='sm'
                        variant='link'
                        className='h-auto min-w-0 shrink p-0 text-left whitespace-normal text-foreground'
                      >
                        {row.title}
                      </Button>
                    ) : (
                      row.path
                    )}
                    {id && <PostChatMarker chat={props.chats[id]} />}
                  </div>
                  {row.diagnostics
                    .filter((item) => item.severity === 'error')
                    .map((item) => (
                      <div
                        key={item.path + item.message}
                        className='text-xs text-muted-foreground'
                      >
                        {item.message}
                      </div>
                    ))}
                  {!id && props.onOpenFile && (
                    <Button
                      data-search-result
                      size='sm'
                      variant='link'
                      onClick={() => props.onOpenFile?.(row.path + '/index.md')}
                    >
                      Open Markdown file
                    </Button>
                  )}
                </TableCell>
                <TableCell className='pr-8 text-muted-foreground'>
                  {row.updatedAt ? new Date(row.updatedAt).toLocaleDateString() : '—'}
                </TableCell>
                <TableCell className='pr-8 whitespace-nowrap text-muted-foreground tabular-nums'>
                  {date ? (
                    <span
                      title={
                        (date.kind === 'published' ? 'Published ' : 'Scheduled for ') +
                        date.at.toLocaleString()
                      }
                    >
                      {date.at.toLocaleString(undefined, {
                        year: 'numeric',
                        month: 'numeric',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </span>
                  ) : (
                    '—'
                  )}
                </TableCell>
                <TableCell className='pr-4'>
                  {row.status && <Badge variant={status.tone}>{status.label}</Badge>}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
