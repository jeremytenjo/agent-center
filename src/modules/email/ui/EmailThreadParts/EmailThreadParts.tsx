import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  ArchiveIcon,
  ArrowUpIcon,
  Loader2Icon,
  PaperclipIcon,
  SparklesIcon,
  StarIcon,
  XIcon,
} from 'lucide-react'

import { cn } from 'cn'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import type { EmailReplyMode } from '../../../../schemas/email.schema'
import { EmailReplyModeDropdown } from '../EmailReplyModeDropdown/EmailReplyModeDropdown'
import { errorMessage, useEmailShell } from '../emailData/emailData'
import type { EmailThread } from '../useEmailThread/useEmailThread'
import { validateEmailAttachments } from '../utils/emailAttachments/emailAttachments'
import { projectStorageKey } from '../../../../utils/project/projectStorage/projectStorage'
import { useDraftAttachments } from '../../../conversations/lib/useDraftAttachments/useDraftAttachments'
import { useEmailDraftText } from '../utils/useEmailDraftText/useEmailDraftText'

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

/** A thread's saved reply draft and its attachments, validated and sent together. */
function useReplyDraft(props: {
  accountId: string
  threadId: string
  replyMode: EmailReplyMode
  disabled?: boolean
  onReply: (body: string, files?: File[], mode?: EmailReplyMode) => Promise<void>
}) {
  const draftKey = projectStorageKey({
    key: `email-reply:${props.accountId}:${props.threadId}`,
  })
  const [body, setBody] = useEmailDraftText({ key: `${draftKey}:body` })
  const {
    attachments,
    setAttachments,
    ready: attachmentsReady,
    error: attachmentError,
  } = useDraftAttachments({ draftKey })
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addFiles = (picked: File[]): void => {
    if (picked.length === 0 || !attachmentsReady) return
    const next = [...attachments, ...picked]
    const check = validateEmailAttachments({ files: next })
    if (!check.ok) {
      setError(check.message)
      return
    }
    setError(null)
    setAttachments(next)
  }

  const removeAttachment = (index: number): void => {
    setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))
    setError(null)
  }

  const canSend =
    (Boolean(body.trim()) || attachments.length > 0) &&
    !sending &&
    !props.disabled &&
    attachmentsReady

  const send = async (): Promise<void> => {
    const trimmed = body.trim()
    if ((!trimmed && attachments.length === 0) || sending || !attachmentsReady) return
    setSending(true)
    setError(null)
    try {
      await props.onReply(trimmed, attachments, props.replyMode)
      setBody('')
      setAttachments([])
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      setSending(false)
    }
  }

  return {
    body,
    setBody,
    attachments,
    attachmentError,
    sending,
    error,
    addFiles,
    removeAttachment,
    canSend,
    send,
  }
}

function composerRecipientText(props: {
  mode: EmailReplyMode
  recipientName?: string
  replyAllRecipients?: readonly string[]
  replyRecipients?: readonly string[]
}): {
  replyAllNames: readonly string[]
  replyNames: readonly string[]
  placeholder: string
} {
  const fallback = props.recipientName ? [props.recipientName] : []
  const replyAllNames = props.replyAllRecipients?.length
    ? props.replyAllRecipients
    : fallback
  const replyNames = props.replyRecipients?.length ? props.replyRecipients : fallback
  const active = props.mode === 'reply-all' ? replyAllNames : replyNames
  return {
    replyAllNames,
    replyNames,
    placeholder: active.length > 0 ? `Message ${active.join(', ')}…` : 'Reply…',
  }
}

/**
 * The reply field pinned under a thread. Desktop sends on Enter (Shift+Enter
 * for a new line); touch keyboards keep Enter for new lines and send with the
 * button or Cmd/Ctrl+Enter.
 */
export function EmailReplyComposer(props: {
  accountId: string
  threadId: string
  recipientName?: string
  replyAllRecipients?: readonly string[]
  replyRecipients?: readonly string[]
  disabled?: boolean
  focusTrigger?: number
  onReply: (body: string, files?: File[], mode?: EmailReplyMode) => Promise<void>
  className?: string
}) {
  const { touch } = useEmailShell()
  const [replyMode, setReplyMode] = useState<EmailReplyMode>('reply-all')
  const draft = useReplyDraft({
    accountId: props.accountId,
    threadId: props.threadId,
    replyMode,
    disabled: props.disabled,
    onReply: props.onReply,
  })
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const formRef = useRef<HTMLFormElement | null>(null)
  const id = useId()
  const { replyAllNames, replyNames, placeholder } = composerRecipientText({
    mode: replyMode,
    recipientName: props.recipientName,
    replyAllRecipients: props.replyAllRecipients,
    replyRecipients: props.replyRecipients,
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
      <div className='flex items-end gap-1.5 rounded-[22px] border border-border bg-card py-1.5 pr-1.5 pl-1.5 transition-shadow focus-within:border-ring/40 focus-within:ring-2 focus-within:ring-ring/20'>
        <button
          type='button'
          aria-label='Attach files'
          title='Attach files (up to 10, 25 MB total)'
          disabled={draft.sending || props.disabled}
          onClick={() => fileInputRef.current?.click()}
          className={cn(
            'flex shrink-0 touch-manipulation items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50',
            touch ? 'size-10' : 'size-8',
          )}
        >
          <PaperclipIcon className='size-4' />
        </button>
        <label htmlFor={id} className='sr-only'>
          Reply message
        </label>
        <textarea
          ref={textareaRef}
          id={id}
          rows={1}
          value={draft.body}
          onChange={(event) => draft.setBody(event.target.value)}
          placeholder={placeholder}
          disabled={draft.sending || props.disabled}
          enterKeyHint={touch ? 'enter' : 'send'}
          autoCapitalize='sentences'
          spellCheck
          className={cn(
            'h-auto max-h-36 w-full flex-1 resize-none bg-transparent leading-5 text-foreground outline-none [field-sizing:content] placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50',
            touch ? 'min-h-10 py-2.5 text-base' : 'min-h-8 py-1.5 text-sm',
          )}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            const command = event.metaKey || event.ctrlKey
            if (touch ? !command : event.shiftKey && !command) return
            event.preventDefault()
            if (event.nativeEvent.isComposing || event.keyCode === 229) return
            formRef.current?.requestSubmit()
          }}
        />
        <EmailReplyModeDropdown
          mode={replyMode}
          onChange={setReplyMode}
          replyAllRecipients={replyAllNames}
          replyRecipients={replyNames}
          disabled={draft.sending || props.disabled}
          touch={touch}
        />
        <button
          type='submit'
          aria-label={draft.sending ? 'Sending reply' : 'Send reply'}
          title={touch ? 'Send' : 'Send (Enter)'}
          disabled={!draft.canSend}
          className={cn(
            'flex shrink-0 touch-manipulation items-center justify-center rounded-full transition-colors',
            touch ? 'size-10' : 'size-8',
            draft.canSend
              ? 'bg-info text-info-foreground hover:opacity-90'
              : 'bg-muted text-muted-foreground opacity-50',
          )}
        >
          {draft.sending ? spinner : <ArrowUpIcon className='size-4' />}
        </button>
      </div>
    </form>
  )
}
