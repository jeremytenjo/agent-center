import { Loader2Icon, PaperclipIcon, SaveIcon, SendIcon, XIcon } from 'lucide-react'
import { Button } from '../../../../../components/ui/button'
import {
  DialogClose,
  DialogDescription,
  DialogTitle,
} from '../../../../../components/ui/dialog'
import type { EmailComposeState } from '../../useEmailCompose/useEmailCompose'

type Compose = EmailComposeState

export function SendButton(props: { compose: Compose; className?: string }) {
  return (
    <Button
      type='submit'
      title='Send (⌘/Ctrl+Enter)'
      disabled={!props.compose.canSend}
      className={props.className}
    >
      {props.compose.sending ? (
        <Loader2Icon className='size-3.5 motion-safe:animate-spin' />
      ) : (
        <SendIcon data-icon='inline-start' />
      )}
      Send
    </Button>
  )
}

export /** The phone's top bar: Close, the title and sender, Attach, Save draft and Send, above the keyboard. */
function PhoneComposeBar(props: {
  compose: Compose
  title: string
  accountLabel: string
  onAttach: () => void
  onSaveDraft: () => void
}) {
  return (
    <div className='flex shrink-0 items-center gap-1 border-b border-border px-2 pt-[calc(env(safe-area-inset-top,0px)+0.5rem)] pb-2'>
      <DialogClose asChild>
        <Button
          type='button'
          variant='ghost'
          size='icon-lg'
          className='size-11'
          aria-label='Close'
        >
          <XIcon />
        </Button>
      </DialogClose>
      <div className='flex min-w-0 flex-1 flex-col'>
        <DialogTitle className='truncate'>{props.title}</DialogTitle>
        <DialogDescription className='truncate text-xs'>
          From {props.accountLabel}
        </DialogDescription>
      </div>
      <Button
        type='button'
        variant='ghost'
        size='icon-lg'
        className='size-11'
        aria-label='Attach files'
        disabled={props.compose.sending}
        onClick={props.onAttach}
      >
        <PaperclipIcon />
      </Button>
      <Button
        type='button'
        variant='ghost'
        size='icon-lg'
        className='size-11'
        aria-label='Save draft'
        disabled={props.compose.sending || props.compose.savingDraft}
        onClick={props.onSaveDraft}
      >
        <SaveIcon />
      </Button>
      <SendButton compose={props.compose} className='h-11 rounded-full px-4' />
    </div>
  )
}
