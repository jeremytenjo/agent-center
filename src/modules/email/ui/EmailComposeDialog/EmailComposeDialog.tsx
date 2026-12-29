import type { OutboxDraft } from '../../../../schemas/email.schema'
import { usePhoneLayout } from '../../../../utils/host/host/usePhoneLayout'
import { useId, useRef, type RefObject } from 'react'
import { PaperclipIcon, SaveIcon } from 'lucide-react'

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
import { useVisualViewport } from '../../../../utils/host/host/useVisualViewport'
import { useEmailCompose } from '../useEmailCompose/useEmailCompose'
import { EmailAttachmentChips } from '../EmailThreadParts/EmailThreadParts'
import { useEmailShell } from '../emailData/emailData'
import { RecipientField } from './RecipientField/RecipientField'
import { useCopyFields } from './CopyFields/CopyFields'
import { useComposerFrame } from './useComposerFrame/useComposerFrame'
import { PhoneComposeBar, SendButton } from './PhoneComposeBar/PhoneComposeBar'
import type { ComposedDraft } from '../utils/emailDraftStore/emailDraftStore'

type Compose = ReturnType<typeof useEmailCompose>['compose']

/** To, Subject and the message, then attachments and any error. */
function ComposeFields(props: {
  compose: Compose
  /** The message fills the height left over (a phone, or a resized composer). */
  fill: boolean
  fileInputRef: RefObject<HTMLInputElement | null>
}) {
  const id = useId()
  const { compose, fill } = props
  const subjectRef = useRef<HTMLInputElement | null>(null)
  const bodyRef = useRef<HTMLTextAreaElement | null>(null)
  const copies = useCopyFields({ compose, subjectRef })
  return (
    <>
      {compose.reply ? (
        <p className='text-sm break-words'>Reply to {compose.reply}</p>
      ) : (
        <>
          <RecipientField
            compose={compose}
            onNext={() => copies.next('to')}
            trailing={copies.toggles}
          />
          {copies.fields}
          <div className='space-y-1'>
            <label htmlFor={`${id}-subject`} className='block text-xs font-medium'>
              Subject{' '}
              <span className='font-normal text-muted-foreground'>(required)</span>
            </label>
            <Input
              id={`${id}-subject`}
              ref={subjectRef}
              value={compose.subject}
              onChange={(event) => compose.setSubject(event.target.value)}
              placeholder='Subject'
              aria-label='Subject'
              aria-required
              aria-invalid={Boolean(compose.fieldErrors.subject && compose.subject)}
              aria-describedby={
                compose.fieldErrors.subject ? `${id}-subject-hint` : undefined
              }
              autoCapitalize='sentences'
              enterKeyHint='next'
              disabled={compose.sending}
              onKeyDown={(event) => {
                // Return moves on to the message instead of sending the email.
                if (
                  event.key !== 'Enter' ||
                  event.nativeEvent.isComposing ||
                  event.keyCode === 229
                )
                  return
                event.preventDefault()
                bodyRef.current?.focus()
              }}
            />
            {compose.fieldErrors.subject && (
              <p
                id={`${id}-subject-hint`}
                className={cn(
                  'text-xs',
                  compose.subject.trim() ? 'text-destructive' : 'text-muted-foreground',
                )}
              >
                {compose.fieldErrors.subject}
              </p>
            )}
          </div>
        </>
      )}
      <label htmlFor={`${id}-body`} className='text-xs font-medium'>
        Message body
      </label>
      <Textarea
        id={`${id}-body`}
        ref={bodyRef}
        value={compose.body}
        onChange={(event) => compose.setBody(event.target.value)}
        placeholder='Write your message or attach a file…'
        aria-invalid={Boolean(compose.fieldErrors.body)}
        aria-describedby={compose.fieldErrors.body ? `${id}-body-error` : undefined}
        autoCapitalize='sentences'
        spellCheck
        rows={12}
        disabled={compose.sending}
        // The composer's own size sets the message's, so it has no resize grip.
        className={cn('resize-none', fill && 'min-h-36 flex-1')}
        onKeyDown={(event) => {
          if (
            (event.metaKey || event.ctrlKey) &&
            event.key === 'Enter' &&
            !event.nativeEvent.isComposing &&
            event.keyCode !== 229
          ) {
            event.preventDefault()
            void compose.submit()
          }
        }}
      />
      {compose.fieldErrors.body && (
        <p id={`${id}-body-error`} className='text-xs text-destructive'>
          {compose.fieldErrors.body}
        </p>
      )}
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
  onSaveDraft: () => void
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
            <div className='flex items-center gap-2'>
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
              <Button
                type='button'
                variant='outline'
                size='sm'
                disabled={compose.sending || compose.savingDraft}
                onClick={props.onSaveDraft}
              >
                <SaveIcon data-icon='inline-start' />
                Save draft
              </Button>
            </div>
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
  recovered?: OutboxDraft
  initialSubject?: string
  initialBody?: string
  /**
   * Keeps the message somewhere other than this composer's own saved fields
   * when it is closed without sending (the outbox's undone emails).
   */
  onKeepDraft?: (draft: ComposedDraft) => void | Promise<void>
  /** The Gmail draft being edited: Save draft updates it and sending deletes it. */
  gmailDraftId?: string
  /** After Save draft stored the message in Gmail and emptied the composer. */
  onDraftSaved?: () => void
  onSent: () => void
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const touch = useEmailShell().touch
  const phone = usePhoneLayout() || touch
  const viewport = useVisualViewport()
  const { compose } = useEmailCompose({
    enabled: props.open,
    ...(props.recovered ? { recovered: props.recovered } : {}),
    accountId: props.accountId,
    accountLabel: props.accountLabel,
    ...(props.accountEmail ? { accountEmail: props.accountEmail } : {}),
    ...(props.draftScope ? { draftScope: props.draftScope } : {}),
    ...(props.initialSubject !== undefined
      ? { initialSubject: props.initialSubject }
      : {}),
    ...(props.initialBody !== undefined ? { initialBody: props.initialBody } : {}),
    ...(props.gmailDraftId ? { gmailDraftId: props.gmailDraftId } : {}),
    ...(props.onDraftSaved ? { onDraftSaved: props.onDraftSaved } : {}),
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
  // The fields save as they are typed, so closing keeps the draft; a composer
  // with its own place for drafts (the outbox) moves it there first.
  const close = (open: boolean) => {
    if (!open && props.onKeepDraft)
      void props.onKeepDraft({
        to: compose.to,
        cc: compose.copies.cc,
        bcc: compose.copies.bcc,
        subject: compose.subject,
        body: compose.body,
        attachments: compose.attachments,
      })
    props.onOpenChange(open)
  }
  // A new email goes to Gmail's drafts. A reply has no Gmail draft here, so
  // it goes back to its thread's reply box.
  const saveDraft = () => {
    if (compose.reply) close(false)
    else
      void compose.saveDraft().then((saved) => {
        if (saved) props.onOpenChange(false)
      })
  }

  if (phone)
    return (
      <Dialog open={props.open} onOpenChange={close}>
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
              onSaveDraft={saveDraft}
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
      onOpenChange={close}
      title={title}
      accountLabel={props.accountLabel}
      compose={compose}
      fileInputRef={fileInputRef}
      onSubmit={submit}
      onAttach={attach}
      onSaveDraft={saveDraft}
    />
  )
}
