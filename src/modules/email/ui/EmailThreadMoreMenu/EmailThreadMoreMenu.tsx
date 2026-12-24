import {
  ForwardIcon,
  Loader2Icon,
  MailIcon,
  MailOpenIcon,
  MoreHorizontalIcon,
  Trash2Icon,
} from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'
import type { EmailThread } from '../useEmailThread/useEmailThread'

/** Overflow menu on the thread header: Forward, Mark as read/unread, and Delete. */
export function EmailThreadMoreMenu(props: {
  thread: EmailThread
  onForward: () => void
}) {
  const unread = Boolean(props.thread.summary?.unread)
  const deleting = props.thread.busy === 'trash'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size='icon-sm'
          variant='ghost'
          aria-label='More actions'
          title='More actions'
        >
          <MoreHorizontalIcon className='size-4' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='w-48'>
        <DropdownMenuItem onSelect={props.onForward}>
          <ForwardIcon className='size-4' />
          Forward
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void props.thread.toggleUnread()}>
          {unread ? <MailOpenIcon className='size-4' /> : <MailIcon className='size-4' />}
          {unread ? 'Mark as read' : 'Mark as unread'}
          <DropdownMenuShortcut aria-hidden='true'>u</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant='destructive'
          disabled={deleting}
          onSelect={() => void props.thread.trash()}
        >
          {deleting ? (
            <Loader2Icon className='size-4 motion-safe:animate-spin' />
          ) : (
            <Trash2Icon className='size-4' />
          )}
          Delete
          <DropdownMenuShortcut aria-hidden='true'>#</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
