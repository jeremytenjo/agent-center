import { MoreHorizontalIcon } from 'lucide-react'

import { PinStateIcon } from '../../../../components/ui/PinStateIcon'
import { Button } from '../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'

/** Open-conversation header actions gated by host capabilities. */
export function ConversationActionsMenu(props: {
  canRename: boolean
  canDelete: boolean
  onRename: () => void
  onDelete: () => void
  /** Shows Pin or Unpin when given. */
  pinned?: boolean
  onTogglePin?: () => void
}) {
  const canPin = Boolean(props.onTogglePin)
  if (!props.canRename && !props.canDelete && !canPin) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type='button'
          variant='outline'
          size='icon-sm'
          className='shrink-0'
          aria-label='Conversation actions'
          title='Conversation actions'
        >
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        {canPin ? (
          <DropdownMenuItem onSelect={props.onTogglePin}>
            <PinStateIcon pinned={props.pinned === true} />
            {props.pinned ? 'Unpin' : 'Pin'}
          </DropdownMenuItem>
        ) : null}
        {props.canRename ? (
          <DropdownMenuItem onSelect={props.onRename}>Rename</DropdownMenuItem>
        ) : null}
        {(props.canRename || canPin) && props.canDelete ? (
          <DropdownMenuSeparator />
        ) : null}
        {props.canDelete ? (
          <DropdownMenuItem variant='destructive' onSelect={props.onDelete}>
            Delete conversation
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
