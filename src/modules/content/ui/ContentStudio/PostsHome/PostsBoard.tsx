import { useState } from 'react'
import { LockIcon, MoreHorizontalIcon } from 'lucide-react'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../../components/ui/dropdown-menu'
import { cn } from '../../../../../lib/utils'
import { PostChatMarker, type PostChats } from './PostChatMarker'
import type { PostRow } from './PostsTable'
import {
  isPostStatus,
  postMoveTargets,
  postStatus,
  postStatuses,
  publishingStatuses,
  type EditorialStatus,
} from './utils/postStatus/postStatus'

type BoardPost = PostRow & { id: string; status: EditorialStatus }

const lockedExplanation = 'Set by publishing. Schedule or publish from the post.'

/**
 * Posts grouped by editorial status. People move posts between Draft, In
 * review, Approved and Archived; Scheduled and Published follow publishing.
 */
export function PostsBoard(props: {
  rows: PostRow[]
  chats: PostChats
  onOpen: (row: PostRow & { id: string }) => void
  onMove: (props: { row: BoardPost; status: EditorialStatus }) => Promise<void>
}) {
  const [dragging, setDragging] = useState<BoardPost>()
  const [over, setOver] = useState<EditorialStatus>()
  const posts = props.rows.flatMap((row) =>
    row.id && isPostStatus(row.status)
      ? [{ ...row, id: row.id, status: row.status }]
      : [],
  )
  const canDrop = (status: EditorialStatus) =>
    Boolean(dragging && postMoveTargets({ status: dragging.status }).includes(status))
  return (
    <div className='flex min-h-0 gap-3 overflow-x-auto pb-2'>
      {postStatuses.map((status) => {
        const column = postStatus({ status })
        const locked = publishingStatuses.includes(status)
        const items = posts.filter((post) => post.status === status)
        return (
          <section
            key={status}
            aria-label={column.label}
            title={locked ? lockedExplanation : undefined}
            onDragOver={(event) => {
              if (!canDrop(status)) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              setOver(status)
            }}
            onDragLeave={() =>
              setOver((current) => (current === status ? undefined : current))
            }
            onDrop={(event) => {
              event.preventDefault()
              const row = dragging
              setOver(undefined)
              setDragging(undefined)
              if (row && canDrop(status)) void props.onMove({ row, status })
            }}
            className={cn(
              'flex w-64 shrink-0 flex-col gap-2 rounded-xl border bg-muted/30 p-2 transition-colors motion-reduce:transition-none',
              over === status && 'border-primary bg-primary/5',
              dragging && !canDrop(status) && 'opacity-60',
            )}
          >
            <header className='flex items-center justify-between gap-2 px-1 py-0.5'>
              <h3 className='flex items-center gap-1.5 text-sm font-medium'>
                {column.label}
                {locked && (
                  <LockIcon
                    className='size-3 text-muted-foreground'
                    aria-label={lockedExplanation}
                  />
                )}
              </h3>
              <span className='text-xs text-muted-foreground tabular-nums'>
                {items.length}
              </span>
            </header>
            {items.map((post) => {
              const targets = postMoveTargets({ status: post.status })
              return (
                <article
                  key={post.projectId + post.path}
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', post.id)
                    setDragging(post)
                  }}
                  onDragEnd={() => {
                    setDragging(undefined)
                    setOver(undefined)
                  }}
                  className='flex cursor-grab flex-col gap-2 rounded-lg border bg-card p-2.5 shadow-xs active:cursor-grabbing'
                >
                  <div className='flex items-start gap-1'>
                    <Button
                      data-search-result
                      variant='link'
                      size='sm'
                      className='h-auto min-w-0 flex-1 justify-start p-0 text-left whitespace-normal text-foreground'
                      onClick={() => props.onOpen(post)}
                    >
                      {post.title ?? post.id}
                    </Button>
                    <PostChatMarker chat={props.chats[post.id]} />
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant='ghost'
                          size='icon-xs'
                          aria-label={'Move ' + (post.title ?? post.id)}
                        >
                          <MoreHorizontalIcon />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align='end'>
                        {targets.map((target) => (
                          <DropdownMenuItem
                            key={target}
                            onSelect={() =>
                              void props.onMove({ row: post, status: target })
                            }
                          >
                            Move to {postStatus({ status: target }).label.toLowerCase()}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <div className='flex flex-wrap items-center gap-1 text-xs text-muted-foreground'>
                    {post.type && <span>{post.type}</span>}
                    {post.featureId && <Badge variant='outline'>{post.featureId}</Badge>}
                    {post.publications.map((item) => (
                      <Badge
                        key={item.destination}
                        variant={item.status === 'published' ? 'success' : 'outline'}
                      >
                        {item.destination}
                      </Badge>
                    ))}
                  </div>
                </article>
              )
            })}
            {!items.length && (
              <p className='px-1 py-3 text-xs text-muted-foreground'>
                {locked ? lockedExplanation : 'No posts'}
              </p>
            )}
          </section>
        )
      })}
    </div>
  )
}
