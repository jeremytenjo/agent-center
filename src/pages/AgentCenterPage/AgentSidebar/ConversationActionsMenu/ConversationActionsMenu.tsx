import { MoreHorizontalIcon } from 'lucide-react'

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
}) {
  if (!props.canRename && !props.canDelete) return null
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
        {props.canRename ? (
          <DropdownMenuItem onSelect={props.onRename}>Rename</DropdownMenuItem>
        ) : null}
        {props.canRename && props.canDelete ? <DropdownMenuSeparator /> : null}
        {props.canDelete ? (
          <DropdownMenuItem variant='destructive' onSelect={props.onDelete}>
            Delete conversation
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
