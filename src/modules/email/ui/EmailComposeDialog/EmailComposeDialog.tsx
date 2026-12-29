import { useRef } from 'react'
import { Loader2Icon, PaperclipIcon, SendIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { Input } from '../../../../components/ui/input'
import { Textarea } from '../../../../components/ui/textarea'
import { cn } from 'cn'
import { useEmailCompose } from '../useEmailCompose/useEmailCompose'
import { EmailAttachmentChips } from '../EmailThreadParts/EmailThreadParts'
import { useEmailShell } from '../emailData/emailData'

type Compose = ReturnType<typeof useEmailCompose>['compose']

/** The To field, with suggested recipients as a listbox under it. */
function RecipientField(props: { compose: Compose }) {
  const { compose } = props
  return (
    <div className='relative'>
      <Input
        autoFocus
        inputMode='email'
        autoCapitalize='none'
        autoCorrect='off'
        autoComplete='off'
        role='combobox'
        aria-autocomplete='list'
        aria-expanded={compose.showSuggestions}
        aria-controls={compose.listboxId}
        aria-activedescendant={
          compose.showSuggestions
            ? `${compose.listboxId}-${compose.highlighted}`
            : undefined
        }
        value={compose.to}
        onChange={(event) => compose.setTo(event.target.value)}
        onFocus={() => compose.setToFocused(true)}
        onBlur={() => compose.setToFocused(false)}
        onKeyDown={(event) => compose.handleToKeyDown({ event })}
        placeholder='To (e.g. alex@example.com)'
        aria-label='To'
        disabled={compose.sending}
      />
      {compose.showSuggestions && (
        <ul
          id={compose.listboxId}
          role='listbox'
          aria-label='Suggested recipients'
          className='absolute inset-x-0 top-full z-50 mt-1 flex max-h-64 flex-col overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md'
        >
          {compose.suggestions.map((suggestion, index) => (
            <li
              key={suggestion.email}
              id={`${compose.listboxId}-${index}`}
              role='option'
              aria-selected={index === compose.highlighted}
              // Keep focus in the input so the keyboard stays open on phones.
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => compose.setActiveSuggestion(index)}
              onClick={() => compose.pickSuggestion({ email: suggestion.email })}
              className={cn(
                'flex min-h-11 cursor-pointer flex-col justify-center rounded-sm px-2 py-1.5 text-sm',
                index === compose.highlighted && 'bg-accent text-accent-foreground',
              )}
            >
              <span className='truncate'>{suggestion.name || suggestion.email}</span>
              {suggestion.name && (
                <span className='truncate text-xs text-muted-foreground'>
                  {suggestion.email}
                </span>
              )}
            </li>
          ))}
          {compose.contactHint && (
            <li role='presentation' className='px-2 py-1.5 text-xs text-muted-foreground'>
              {compose.contactHint}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}

/**
 * Composer for sending a new or forwarded email from the selected account. A
 * phone shows it as a modal; the desktop docks it to the bottom right without
 * blocking the page, so the inbox and threads stay usable while it is open.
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
  const docked = !useEmailShell().touch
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

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange} modal={!docked}>
      <DialogContent
        className={cn(
          'max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl',
          docked &&
            'top-auto right-4 bottom-4 left-auto w-[min(36rem,calc(100%-2rem))] translate-x-0 translate-y-0 shadow-lg sm:max-w-none',
        )}
        {...(docked
          ? {
              // Docked, the page stays usable: clicks elsewhere keep it open,
              // and Escape closes only the composer, not the open thread.
              onInteractOutside: (event: Event) => event.preventDefault(),
              onEscapeKeyDown: (event: KeyboardEvent) => event.stopPropagation(),
            }
          : {})}
      >
        <DialogHeader>
          <DialogTitle>{props.title ?? 'New email'}</DialogTitle>
          <DialogDescription>From {props.accountLabel}</DialogDescription>
        </DialogHeader>
        <form
          className='flex flex-col gap-3'
          onSubmit={(event) => {
            event.preventDefault()
            void compose.submit()
          }}
        >
          <RecipientField compose={compose} />
          <Input
            value={compose.subject}
            onChange={(event) => compose.setSubject(event.target.value)}
            placeholder='Subject'
            aria-label='Subject'
            disabled={compose.sending}
          />
          <Textarea
            value={compose.body}
            onChange={(event) => compose.setBody(event.target.value)}
            placeholder='Write your message…'
            aria-label='Message body'
            rows={8}
            disabled={compose.sending}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault()
                void compose.submit()
              }
            }}
          />
          <input
            ref={fileInputRef}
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
          <DialogFooter className='flex-row items-center justify-between gap-2 sm:justify-between'>
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={compose.sending}
              onClick={() => fileInputRef.current?.click()}
            >
              <PaperclipIcon data-icon='inline-start' />
              Attach
            </Button>
            <Button type='submit' disabled={!compose.canSend}>
              {compose.sending ? (
                <Loader2Icon className='size-3.5 animate-spin' />
              ) : (
                <SendIcon data-icon='inline-start' />
              )}
              Send
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
