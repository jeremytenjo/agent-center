import { useRef, type RefObject } from 'react'
import { Loader2Icon, PaperclipIcon, SendIcon, XIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { Input } from '../../../../components/ui/input'
import { Textarea } from '../../../../components/ui/textarea'
import { cn } from 'cn'
import { useVisualViewport } from '../../../../utils/host/host/useVisualViewport'
import { useEmailCompose } from '../useEmailCompose/useEmailCompose'
import { EmailAttachmentChips } from '../EmailThreadParts/EmailThreadParts'
import { useEmailShell } from '../emailData/emailData'
import { RecipientField } from './RecipientField/RecipientField'
import { useCopyFields } from './CopyFields/CopyFields'
import { useComposerFrame } from './useComposerFrame/useComposerFrame'

type Compose = ReturnType<typeof useEmailCompose>['compose']

function SendButton(props: { compose: Compose; className?: string }) {
  return (
    <Button type='submit' disabled={!props.compose.canSend} className={props.className}>
      {props.compose.sending ? (
        <Loader2Icon className='size-3.5 motion-safe:animate-spin' />
      ) : (
        <SendIcon data-icon='inline-start' />
      )}
      Send
    </Button>
  )
}

/** To, Subject and the message, then attachments and any error. */
function ComposeFields(props: {
  compose: Compose
  /** The message fills the height left over (a phone, or a resized composer). */
  fill: boolean
  fileInputRef: RefObject<HTMLInputElement | null>
}) {
  const { compose, fill } = props
  const subjectRef = useRef<HTMLInputElement | null>(null)
  const bodyRef = useRef<HTMLTextAreaElement | null>(null)
  const copies = useCopyFields({ compose, subjectRef })
  return (
    <>
      <RecipientField
        compose={compose}
        onNext={() => copies.next('to')}
        trailing={copies.toggles}
      />
      {copies.fields}
      <Input
        ref={subjectRef}
        value={compose.subject}
        onChange={(event) => compose.setSubject(event.target.value)}
        placeholder='Subject'
        aria-label='Subject'
        autoCapitalize='sentences'
        enterKeyHint='next'
        disabled={compose.sending}
        onKeyDown={(event) => {
          // Return moves on to the message instead of sending the email.
          if (event.key !== 'Enter') return
          event.preventDefault()
          bodyRef.current?.focus()
        }}
      />
      <Textarea
        ref={bodyRef}
        value={compose.body}
        onChange={(event) => compose.setBody(event.target.value)}
        placeholder='Write your message…'
        aria-label='Message body'
        autoCapitalize='sentences'
        spellCheck
        rows={8}
        disabled={compose.sending}
        // The composer's own size sets the message's, so it has no resize grip.
        className={cn('resize-none', fill && 'min-h-24 flex-1')}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault()
            void compose.submit()
          }
        }}
      />
      <input
        ref={props.fileInputRef}
        type='file'
        multiple
        className='hidden'
        onChange={(event) => {
          compose.addAttachments(Array.from(event.target.files ?? []))
          event.target.value = ''
        }}
      />
      {compose.attachments.length > 0 ? (
        <EmailAttachmentChips
          files={compose.attachments}
          onRemove={compose.removeAttachment}
        />
      ) : null}
      {compose.error && <ErrorMessage size='sm' message={compose.error} />}
    </>
  )
}

/** The phone's top bar: Close, the title and sender, Attach and Send, above the keyboard. */
function PhoneComposeBar(props: {
  compose: Compose
  title: string
  accountLabel: string
  onAttach: () => void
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
      <SendButton compose={props.compose} className='h-11 rounded-full px-4' />
    </div>
  )
}

/**
 * The desktop composer: docked bottom right without blocking the page, moved
 * by its header and resized from its top-left edges (`useComposerFrame`).
 */
function DesktopComposer(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  accountLabel: string
  compose: Compose
  fileInputRef: RefObject<HTMLInputElement | null>
  onSubmit: (event: React.FormEvent) => void
  onAttach: () => void
}) {
  const { compose } = props
  const frame = useComposerFrame()
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange} modal={false}>
      <DialogContent
        style={frame.style}
        className={cn(
          'top-auto left-auto max-h-[calc(100dvh-2rem)] max-w-none translate-x-0 translate-y-0 overflow-y-auto shadow-lg sm:max-w-none',
          frame.sized && 'flex flex-col',
        )}
        // Docked, the page stays usable: clicks elsewhere keep it open, and
        // Escape closes only the composer, not the open thread.
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => event.stopPropagation()}
      >
        {frame.resizeHandle}
        <DialogHeader
          {...frame.moveHandle}
          className={cn('pr-8', frame.moveHandle.className)}
        >
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription>From {props.accountLabel}</DialogDescription>
        </DialogHeader>
        <form
          className={cn('flex flex-col gap-3', frame.sized && 'min-h-0 flex-1')}
          onSubmit={props.onSubmit}
        >
          <ComposeFields
            compose={compose}
            fill={frame.sized}
            fileInputRef={props.fileInputRef}
          />
          <DialogFooter className='flex-row items-center justify-between gap-2 sm:justify-between'>
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={compose.sending}
              onClick={props.onAttach}
            >
              <PaperclipIcon data-icon='inline-start' />
              Attach
            </Button>
            <SendButton compose={compose} />
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Composer for sending a new or forwarded email from the selected account. A
 * phone gives it the whole screen, sized above the keyboard, with Send in the
 * top bar; the desktop docks it to the bottom right without blocking the page,
 * so the inbox and threads stay usable while it is open.
 */
export function EmailComposeDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  accountId: string
  accountLabel: string
  /** The account's own address, left out of the To suggestions. */
  accountEmail?: string
  title?: string
  draftScope?: string
  initialSubject?: string
  initialBody?: string
  onSent: () => void
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const phone = useEmailShell().touch
  const viewport = useVisualViewport()
  const { compose } = useEmailCompose({
    enabled: props.open,
    accountId: props.accountId,
    accountLabel: props.accountLabel,
    ...(props.accountEmail ? { accountEmail: props.accountEmail } : {}),
    ...(props.draftScope ? { draftScope: props.draftScope } : {}),
    ...(props.initialSubject !== undefined
      ? { initialSubject: props.initialSubject }
      : {}),
    ...(props.initialBody !== undefined ? { initialBody: props.initialBody } : {}),
    onSent: () => {
      props.onSent()
      props.onOpenChange(false)
    },
  })
  const title = props.title ?? 'New email'
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    void compose.submit()
  }
  const attach = () => fileInputRef.current?.click()

  if (phone)
    return (
      <Dialog open={props.open} onOpenChange={props.onOpenChange}>
        <DialogContent
          showCloseButton={false}
          style={viewport.style}
          className='inset-0 flex h-dvh max-h-none w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none p-0 ring-0 sm:max-w-none'
        >
          <form className='flex min-h-0 flex-1 flex-col' onSubmit={submit}>
            <PhoneComposeBar
              compose={compose}
              title={title}
              accountLabel={props.accountLabel}
              onAttach={attach}
            />
            <div className='flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+0.75rem)]'>
              <ComposeFields compose={compose} fill fileInputRef={fileInputRef} />
            </div>
          </form>
        </DialogContent>
      </Dialog>
    )

  return (
    <DesktopComposer
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={title}
      accountLabel={props.accountLabel}
      compose={compose}
      fileInputRef={fileInputRef}
      onSubmit={submit}
      onAttach={attach}
    />
  )
}
