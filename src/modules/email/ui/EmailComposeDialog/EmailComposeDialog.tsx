import { useRef } from 'react'
import { Loader2Icon, PaperclipIcon, SendIcon, XIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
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

/** Modal composer for sending a new email from the selected account. */
export function EmailComposeDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  accountId: string
  accountLabel: string
  /** The account's own address, left out of the To suggestions. */
  accountEmail?: string
  onSent: () => void
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const { compose } = useEmailCompose({
    enabled: props.open,
    accountId: props.accountId,
    accountLabel: props.accountLabel,
    ...(props.accountEmail ? { accountEmail: props.accountEmail } : {}),
    onSent: () => {
      props.onSent()
      props.onOpenChange(false)
    },
  })

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className='max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl'>
        <DialogHeader>
          <DialogTitle>New email</DialogTitle>
          <DialogDescription>From {props.accountLabel}</DialogDescription>
        </DialogHeader>
        <form
          className='flex flex-col gap-3'
          onSubmit={(event) => {
            event.preventDefault()
            void compose.submit()
          }}
        >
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
                    <span className='truncate'>
                      {suggestion.name || suggestion.email}
                    </span>
                    {suggestion.name && (
                      <span className='truncate text-xs text-muted-foreground'>
                        {suggestion.email}
                      </span>
                    )}
                  </li>
                ))}
                {compose.contactHint && (
                  <li
                    role='presentation'
                    className='px-2 py-1.5 text-xs text-muted-foreground'
                  >
                    {compose.contactHint}
                  </li>
                )}
              </ul>
            )}
          </div>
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
            <ul
              aria-label='Attached files'
              className='flex flex-wrap items-center gap-1.5'
            >
              {compose.attachments.map((file, index) => (
                <li
                  key={`${file.name}-${file.size}-${index}`}
                  className='inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-muted/60 py-1 pr-1.5 pl-2.5 text-xs text-foreground'
                >
                  <PaperclipIcon
                    aria-hidden='true'
                    className='size-3 shrink-0 text-muted-foreground'
                  />
                  <span className='max-w-44 truncate'>{file.name}</span>
                  <button
                    type='button'
                    aria-label={`Remove ${file.name}`}
                    onClick={() => compose.removeAttachment(index)}
                    className='flex size-5 shrink-0 touch-manipulation items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground'
                  >
                    <XIcon className='size-3' />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {compose.error && (
            <p role='alert' className='text-xs text-destructive'>
              {compose.error}
            </p>
          )}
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
