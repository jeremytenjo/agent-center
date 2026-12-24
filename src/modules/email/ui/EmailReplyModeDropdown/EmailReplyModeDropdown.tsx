import { ReplyAllIcon, ReplyIcon } from 'lucide-react'

import { cn } from 'cn'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'
import type { EmailReplyMode } from '../../../../schemas/email.schema'

/** Dropdown button in the reply composer that switches between Reply all and Reply. */
export function EmailReplyModeDropdown(props: {
  mode: EmailReplyMode
  onChange: (mode: EmailReplyMode) => void
  replyAllRecipients: readonly string[]
  replyRecipients: readonly string[]
  disabled?: boolean
  touch?: boolean
}) {
  const isReplyAll = props.mode === 'reply-all'
  const label = isReplyAll ? 'Reply all' : 'Reply'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type='button'
          aria-label={`Reply options (${label})`}
          title={label}
          disabled={props.disabled}
          className={cn(
            'flex shrink-0 touch-manipulation items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50',
            props.touch ? 'size-10' : 'size-8',
          )}
        >
          {isReplyAll ? (
            <ReplyAllIcon className='size-4' />
          ) : (
            <ReplyIcon className='size-4' />
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side='top' align='end' className='w-64'>
        <DropdownMenuRadioGroup
          value={props.mode}
          onValueChange={(value) => props.onChange(value as EmailReplyMode)}
        >
          <DropdownMenuRadioItem value='reply-all' className='items-start py-2'>
            <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
              <span className='flex items-center gap-1.5 font-medium'>
                <ReplyAllIcon className='size-3.5 shrink-0 text-muted-foreground' />
                Reply all
              </span>
              {props.replyAllRecipients.length > 0 ? (
                <span className='truncate text-xs text-muted-foreground'>
                  {props.replyAllRecipients.join(', ')}
                </span>
              ) : null}
            </div>
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value='reply' className='items-start py-2'>
            <div className='flex min-w-0 flex-1 flex-col gap-0.5'>
              <span className='flex items-center gap-1.5 font-medium'>
                <ReplyIcon className='size-3.5 shrink-0 text-muted-foreground' />
                Reply
              </span>
              {props.replyRecipients.length > 0 ? (
                <span className='truncate text-xs text-muted-foreground'>
                  {props.replyRecipients.join(', ')}
                </span>
              ) : null}
            </div>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
