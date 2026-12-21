import {
  DragDropProvider,
  useDragOperation,
  useDraggable,
  useDroppable,
} from '@dnd-kit/react'
import { pointerIntersection } from '@dnd-kit/collision'
import { LockIcon, MoreHorizontalIcon } from 'lucide-react'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../../components/ui/dropdown-menu'
import { DragHandle } from '../../../../../components/DragHandle/DragHandle'
import { cn } from '../../../../../lib/utils'
import { dragDropSensors } from '../../../../../lib/dragDropSensors/dragDropSensors'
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

type PostsBoardProps = {
  rows: PostRow[]
  chats: PostChats
  onOpen: (row: PostRow & { id: string }) => void
  onMove: (props: { row: BoardPost; status: EditorialStatus }) => Promise<void>
}

const lockedExplanation = 'Set by publishing. Schedule or publish from the post.'
const postKey = (post: BoardPost): string => `${post.projectId}:${post.path}`

function PostCard(props: {
  post: BoardPost
  chat: PostChats[string]
  onOpen: () => void
  onMove: (status: EditorialStatus) => void
}) {
  const { post } = props
  const targets = postMoveTargets({ status: post.status })
  const { ref, handleRef } = useDraggable({ id: postKey(post), type: post.status })
  return (
    <article
      ref={ref}
      className='flex flex-col gap-2 rounded-lg border bg-card p-2.5 shadow-xs'
    >
      <div className='flex items-start gap-1'>
        <DragHandle handleRef={handleRef} label={`Drag ${post.title ?? post.id}`} />
        <Button
          data-search-result
          variant='link'
          size='sm'
          className='h-auto min-w-0 flex-1 justify-start p-0 text-left whitespace-normal text-foreground'
          onClick={props.onOpen}
        >
          {post.title ?? post.id}
        </Button>
        <PostChatMarker chat={props.chat} />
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
              <DropdownMenuItem key={target} onSelect={() => props.onMove(target)}>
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
}

function PostColumn(props: {
  status: EditorialStatus
  posts: BoardPost[]
  chats: PostChats
  onOpen: PostsBoardProps['onOpen']
  onMove: PostsBoardProps['onMove']
}) {
  const { status, posts } = props
  const column = postStatus({ status })
  const locked = publishingStatuses.includes(status)
  const accepted = postStatuses.filter((sourceStatus) =>
    postMoveTargets({ status: sourceStatus }).includes(status),
  )
  const { ref, isDropTarget } = useDroppable({
    id: status,
    accept: accepted,
    collisionDetector: pointerIntersection,
  })
  const { source } = useDragOperation()
  const canDrop =
    typeof source?.type === 'string' &&
    isPostStatus(source.type) &&
    accepted.includes(source.type)
  return (
    <section
      ref={ref}
      aria-label={column.label}
      title={locked ? lockedExplanation : undefined}
      className={cn(
        'flex w-64 shrink-0 flex-col gap-2 rounded-xl border bg-muted/30 p-2 transition-colors motion-reduce:transition-none',
        isDropTarget && canDrop && 'border-primary bg-primary/5',
        source && !canDrop && 'opacity-60',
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
        <span className='text-xs text-muted-foreground tabular-nums'>{posts.length}</span>
      </header>
      {posts.map((post) => (
        <PostCard
          key={postKey(post)}
          post={post}
          chat={props.chats[post.id]}
          onOpen={() => props.onOpen(post)}
          onMove={(status) => void props.onMove({ row: post, status })}
        />
      ))}
      {!posts.length && (
        <p className='px-1 py-3 text-xs text-muted-foreground'>
          {locked ? lockedExplanation : 'No posts'}
        </p>
      )}
    </section>
  )
}

/** Posts move between editorial statuses; publishing controls Scheduled and Published. */
export function PostsBoard(props: PostsBoardProps) {
  const posts = props.rows.flatMap((row) =>
    row.id && isPostStatus(row.status)
      ? [{ ...row, id: row.id, status: row.status }]
      : [],
  )
  return (
    <DragDropProvider
      sensors={dragDropSensors}
      onDragEnd={(event) => {
        const { source, target } = event.operation
        if (
          event.canceled ||
          !source ||
          typeof target?.id !== 'string' ||
          !isPostStatus(target.id)
        )
          return
        const row = posts.find((post) => postKey(post) === source.id)
        if (row && postMoveTargets({ status: row.status }).includes(target.id))
          void props.onMove({ row, status: target.id })
      }}
    >
      <div className='flex min-h-0 gap-3 overflow-x-auto pb-2'>
        {postStatuses.map((status) => (
          <PostColumn
            key={status}
            status={status}
            posts={posts.filter((post) => post.status === status)}
            chats={props.chats}
            onOpen={props.onOpen}
            onMove={props.onMove}
          />
        ))}
      </div>
    </DragDropProvider>
  )
}
