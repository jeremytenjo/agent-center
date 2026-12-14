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
import type { StudioList } from '../studioApi'
import { postStatus } from './utils/postStatus/postStatus'
import { PostChatMarker, type PostChats } from './PostChatMarker'

export type PostRow = StudioList['entries'][number]

export function PostPublications(props: { row: PostRow }) {
  if (!props.row.publications.length)
    return <span className='text-muted-foreground'>—</span>
  return (
    <div className='flex flex-wrap gap-1'>
      {props.row.publications.map((item) => (
        <Badge
          key={item.destination}
          variant={item.status === 'published' ? 'success' : 'outline'}
        >
          {item.destination} · {item.status}
        </Badge>
      ))}
    </div>
  )
}

export function PostsTable(props: {
  rows: PostRow[]
  chats: PostChats
  onOpen: (row: PostRow & { id: string }) => void
  onOpenFile?: (path: string) => void
}) {
  return (
    <div className='overflow-hidden rounded-xl border bg-card'>
      <Table>
        <TableHeader>
          <TableRow>
            {[
              'Title',
              'Status',
              'Publishing',
              'Feature',
              'Type',
              'Updated',
              'Media',
              'Sources',
            ].map((label) => (
              <TableHead key={label}>{label}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {props.rows.map((row) => {
            const id = row.id
            const status = postStatus({ status: row.status })
            return (
              <TableRow key={row.projectId + row.path}>
                <TableCell className='whitespace-normal'>
                  <div className='flex items-center gap-2'>
                    {id ? (
                      <Button
                        size='sm'
                        variant='link'
                        className='h-auto p-0 text-left whitespace-normal'
                        onClick={() => props.onOpen({ ...row, id })}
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
                      size='sm'
                      variant='link'
                      onClick={() => props.onOpenFile?.(row.path + '/index.md')}
                    >
                      Open Markdown file
                    </Button>
                  )}
                </TableCell>
                <TableCell>
                  {row.status && <Badge variant={status.tone}>{status.label}</Badge>}
                </TableCell>
                <TableCell className='whitespace-normal'>
                  <PostPublications row={row} />
                </TableCell>
                <TableCell>{row.featureId ?? 'Project'}</TableCell>
                <TableCell>{row.type ?? '—'}</TableCell>
                <TableCell>
                  {row.updatedAt ? new Date(row.updatedAt).toLocaleDateString() : '—'}
                </TableCell>
                <TableCell>{row.media.length || '—'}</TableCell>
                <TableCell>{row.hasContext ? 'Linked' : '—'}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
