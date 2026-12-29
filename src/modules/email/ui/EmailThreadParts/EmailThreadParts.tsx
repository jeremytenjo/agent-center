import { useEffect, useId, useRef, type ReactNode } from 'react'
import {
  ArchiveIcon,
  ArrowUpIcon,
  ChevronRightIcon,
  Loader2Icon,
  PaperclipIcon,
  SparklesIcon,
  StarIcon,
  XIcon,
} from 'lucide-react'

import { cn } from 'cn'
import type { EmailReplyMode } from '../../../../schemas/email.schema'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { EmailReplyModeDropdown } from '../EmailReplyModeDropdown/EmailReplyModeDropdown'
import { useEmailShell } from '../emailData/emailData'
import type { EmailThread } from '../useEmailThread/useEmailThread'
import {
  useReplyDraft,
  type ReplyOptions,
  type SendReply,
} from './useReplyDraft/useReplyDraft'
import { useReplyHeight } from './useReplyHeight/useReplyHeight'
import { Button } from '../../../../components/ui/button'

/** One inline action on an open thread. Every shell renders the same list its own way. */
export type EmailThreadAction = {
  id: 'star' | 'archive' | 'conversation'
  label: string
  /** Tooltip, with the desktop shortcut. */
  title: string
  icon: ReactNode
  onSelect: () => void
  busy?: boolean
  destructive?: boolean
}

const spinner = <Loader2Icon className='size-4 motion-safe:animate-spin' />

/** The inline actions an open thread offers, in display order. */
export function emailThreadActions(thread: EmailThread): EmailThreadAction[] {
  const starred = Boolean(thread.summary?.starred)
  const actions: EmailThreadAction[] = [
    {
      id: 'star',
      label: starred ? 'Unstar thread' : 'Star thread',
      title: starred ? 'Unstar (s)' : 'Star (s)',
      icon: <StarIcon className={cn('size-4', starred && 'fill-warning text-warning')} />,
      onSelect: () => void thread.toggleStar(),
    },
    {
      id: 'archive',
      label: 'Archive',
      title: 'Archive (e)',
      icon: thread.busy === 'archive' ? spinner : <ArchiveIcon className='size-4' />,
      busy: thread.busy === 'archive',
      onSelect: () => void thread.archive(),
    },
  ]
  if (thread.openConversation) {
    const open = thread.openConversation
    actions.push({
      id: 'conversation',
      label: 'Open agent conversation for this email',
      title: 'Ask an agent about this email',
      icon:
        thread.busy === 'conversation' ? spinner : <SparklesIcon className='size-4' />,
      busy: thread.busy === 'conversation',
      onSelect: () => void open(),
    })
  }
  return actions
}

/** Files attached to an email, each removable. */
export function EmailAttachmentChips(props: {
  files: File[]
  onRemove: (index: number) => void
  className?: string
}) {
  return (
    <ul
      aria-label='Attached files'
      className={cn('flex flex-wrap items-center gap-1.5', props.className)}
    >
      {props.files.map((file, index) => (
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
            onClick={() => props.onRemove(index)}
            className='flex size-5 shrink-0 touch-manipulation items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground'
          >
            <XIcon className='size-3' />
          </button>
        </li>
      ))}
    </ul>
  )
}

function ReplyRecipients(props: {
  recipients: ReplyOptions
  mode: EmailReplyMode
  onChange: (mode: EmailReplyMode) => void
  reply: ReplyOptions
  replyAll: ReplyOptions
  disabled: boolean
  touch: boolean
}) {
  return (
    <div className='flex min-w-0 items-start justify-between gap-2 border-b border-border/60 px-2.5 py-1.5'>
      <details className='group/recipients min-w-0 flex-1 text-xs'>
        <summary
          className={cn(
            'flex cursor-pointer list-none items-center gap-1 text-muted-foreground transition-colors select-none hover:text-foreground focus-visible:text-foreground focus-visible:outline-none [&::-webkit-details-marker]:hidden',
            props.touch ? 'min-h-9' : 'min-h-7',
          )}
        >
          <ChevronRightIcon
            aria-hidden='true'
            className='size-3.5 shrink-0 text-muted-foreground/70 transition-transform group-open/recipients:rotate-90'
          />
          <span className='truncate'>
            To {props.recipients.toHeader || '…'}
            {props.recipients.cc.length > 0 && ` · Cc ${props.recipients.cc.length}`}
          </span>
        </summary>
        <dl className='mt-1.5 grid max-h-28 grid-cols-[auto_1fr] gap-x-2.5 gap-y-1 overflow-auto rounded-lg bg-muted/40 px-2.5 py-2 text-xs'>
          <dt className='font-medium text-muted-foreground'>To</dt>
          <dd className='min-w-0 break-words text-foreground'>
            {props.recipients.toHeader || 'No recipient available'}
          </dd>
          {props.recipients.ccHeader && (
            <>
              <dt className='font-medium text-muted-foreground'>Cc</dt>
              <dd className='min-w-0 break-words text-foreground'>
                {props.recipients.ccHeader}
              </dd>
            </>
          )}
        </dl>
      </details>
      <EmailReplyModeDropdown
        mode={props.mode}
        onChange={props.onChange}
        replyAllRecipients={props.replyAll.recipientNames}
        replyRecipients={props.reply.recipientNames}
        disabled={props.disabled}
        touch={props.touch}
      />
    </div>
  )
}

function ReplyTargetReviewBanner(props: { disabled: boolean; onReview: () => void }) {
  return (
    <div className='flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2'>
      <p role='status' className='text-xs text-muted-foreground'>
        The reply target changed. Review the latest message and recipients.
      </p>
      <Button
        type='button'
        size='sm'
        variant='outline'
        onClick={props.onReview}
        disabled={props.disabled}
      >
        Use current recipients
      </Button>
    </div>
  )
}

function ReplyComposerActions(props: {
  touch: boolean
  attachDisabled: boolean
  sending: boolean
  canSend: boolean
  onAttach: () => void
}) {
  return (
    <div className='flex items-center justify-between gap-2 px-2 pt-1 pb-2'>
      <Button
        type='button'
        variant='ghost'
        size={props.touch ? 'icon-lg' : 'icon'}
        aria-label='Attach files'
        title='Attach files (up to 10, 25 MB total)'
        disabled={props.attachDisabled}
        onClick={props.onAttach}
        className='rounded-full text-muted-foreground hover:text-foreground'
      >
        <PaperclipIcon className='size-4' />
      </Button>
      <Button
        type='submit'
        size={props.touch ? 'default' : 'sm'}
        aria-label={props.sending ? 'Sending reply' : 'Send reply'}
        title='Send (⌘/Ctrl+Enter)'
        disabled={!props.canSend}
        className={cn('rounded-full', props.touch ? 'h-9 px-3.5' : 'h-7 px-3')}
      >
        {props.sending ? spinner : <ArrowUpIcon className='size-3.5' />}
        Send
      </Button>
    </div>
  )
}

export function EmailReplyComposer(props: {
  accountId: string
  threadId: string
  messageId?: string
  reply: ReplyOptions
  replyAll: ReplyOptions
  disabled?: boolean
  focusTrigger?: number
  onReply: SendReply
  className?: string
}) {
  const { touch } = useEmailShell()
  const draft = useReplyDraft({
    accountId: props.accountId,
    threadId: props.threadId,
    messageId: props.messageId,
    reply: props.reply,
    replyAll: props.replyAll,
    disabled: props.disabled,
    onReply: props.onReply,
  })
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const formRef = useRef<HTMLFormElement | null>(null)
  const id = useId()
  const replyHeight = useReplyHeight({
    textareaRef,
    disabled: Boolean(draft.sending || props.disabled),
  })

  useEffect(() => {
    if (props.focusTrigger) requestAnimationFrame(() => textareaRef.current?.focus())
  }, [props.focusTrigger])

  return (
    <form
      ref={formRef}
      className={cn('mx-auto flex w-full max-w-2xl flex-col gap-1.5', props.className)}
      onSubmit={(event) => {
        event.preventDefault()
        void draft.send()
      }}
    >
      <input
        ref={fileInputRef}
        type='file'
        multiple
        className='hidden'
        onChange={(event) => {
          draft.addFiles(Array.from(event.target.files ?? []))
          event.target.value = ''
        }}
      />
      {draft.error || draft.attachmentError ? (
        <ErrorMessage size='sm' message={draft.error ?? draft.attachmentError} />
      ) : null}
      {draft.attachments.length > 0 ? (
        <EmailAttachmentChips
          files={draft.attachments}
          onRemove={draft.removeAttachment}
          className='px-1'
        />
      ) : null}
      {draft.needsReview ? (
        <ReplyTargetReviewBanner
          disabled={!draft.recipients.toHeader || draft.sending}
          onReview={draft.reviewTarget}
        />
      ) : null}
      <div className='relative flex flex-col rounded-2xl border border-input bg-card transition-colors focus-within:border-ring/40'>
        {!touch ? replyHeight.handle : null}
        <ReplyRecipients
          recipients={draft.recipients}
          mode={draft.replyMode}
          onChange={draft.setReplyMode}
          reply={props.reply}
          replyAll={props.replyAll}
          disabled={Boolean(draft.sending || props.disabled || draft.needsReview)}
          touch={touch}
        />
        <label htmlFor={id} className='sr-only'>
          Reply message
        </label>
        <textarea
          ref={textareaRef}
          id={id}
          rows={3}
          value={draft.body}
          onChange={(event) => draft.setBody(event.target.value)}
          placeholder='Write a reply…'
          disabled={draft.sending || props.disabled}
          enterKeyHint='enter'
          autoCapitalize='sentences'
          spellCheck
          style={
            !touch && replyHeight.height !== null
              ? { height: `${replyHeight.height}px` }
              : undefined
          }
          className={cn(
            'block w-full resize-none border-0 bg-transparent leading-relaxed text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-0 disabled:cursor-not-allowed disabled:opacity-50',
            !touch && replyHeight.height !== null
              ? 'overflow-y-auto'
              : 'h-auto max-h-56 [field-sizing:content]',
            touch
              ? 'min-h-16 px-3 pt-2.5 pb-1 text-base'
              : 'min-h-16 px-3 pt-2.5 pb-1 text-sm',
          )}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || (!event.metaKey && !event.ctrlKey)) return
            if (event.nativeEvent.isComposing || event.keyCode === 229) return
            event.preventDefault()
            formRef.current?.requestSubmit()
          }}
        />
        <ReplyComposerActions
          touch={touch}
          attachDisabled={Boolean(draft.sending || props.disabled)}
          sending={draft.sending}
          canSend={draft.canSend}
          onAttach={() => fileInputRef.current?.click()}
        />
      </div>
    </form>
  )
}
