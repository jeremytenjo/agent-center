import { useState } from 'react'
import {
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  MessageCircleMoreIcon,
  PencilIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'
import { QueuedAttachments } from '../../QueuedAttachments/QueuedAttachments'
import type { ComposerQueuedMessage } from '../../../lib/useConversationQueue/useConversationQueue'

/** One queued message, edited in place, deleted, or sent now. */
function QueuedMessageRow(props: {
  message: ComposerQueuedMessage
  editing: boolean
  draft: string
  disabled: boolean
  onDraft: (value: string) => void
  onBeginEdit: () => void
  onSave: () => void
  onCancel: () => void
  onDelete: () => void
  onSend: () => void
}) {
  const { message } = props
  return (
    <li className='flex items-center gap-1.5 border-b border-border/40 px-2 py-1.5 last:border-b-0'>
      <QueuedAttachments files={message.files} />
      {props.editing ? (
        <>
          <input
            value={props.draft}
            onChange={(event) => props.onDraft(event.target.value)}
            autoFocus
            aria-label='Edit queued message'
            className='min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40'
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                props.onSave()
              } else if (event.key === 'Escape') {
                event.preventDefault()
                props.onCancel()
              }
            }}
          />
          <button
            type='button'
            aria-label='Save queued message'
            title='Save queued message'
            className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
            onClick={props.onSave}
          >
            <CheckIcon className='size-3.5' />
          </button>
          <button
            type='button'
            aria-label='Cancel edit'
            title='Cancel edit'
            className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
            onClick={props.onCancel}
          >
            <XIcon className='size-3.5' />
          </button>
        </>
      ) : (
        <>
          <p className='min-w-0 flex-1 truncate px-1 text-sm'>
            {message.text || message.files.map((file) => file.name).join(', ')}
          </p>
          <button
            type='button'
            aria-label='Edit queued message'
            title='Edit queued message'
            className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
            onClick={props.onBeginEdit}
          >
            <PencilIcon className='size-3.5' />
          </button>
          <button
            type='button'
            aria-label='Delete queued message'
            title='Delete queued message'
            className='rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive'
            onClick={props.onDelete}
          >
            <Trash2Icon className='size-3.5' />
          </button>
          <button
            type='button'
            aria-label='Send queued message now'
            title='Send queued message now'
            disabled={props.disabled}
            className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50'
            onClick={props.onSend}
          >
            <ArrowUpIcon className='size-3.5' />
          </button>
        </>
      )}
    </li>
  )
}

export function QueuedMessages(props: {
  messages: ComposerQueuedMessage[]
  open: boolean
  disabled: boolean
  paused?: { reason: string } | null
  onToggle: () => void
  onUpdate: (id: string, text: string) => void
  onDelete: (id: string) => void
  onSend: (message: ComposerQueuedMessage) => void
  onSendAll: () => void
}) {
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  if (props.messages.length === 0) return null
  const beginEdit = (message: ComposerQueuedMessage): void => {
    setEditingId(message.id)
    setDraft(message.text || message.files.map((file) => file.name).join(', '))
  }
  const saveEdit = (): void => {
    if (!editingId) return
    props.onUpdate(editingId, draft.trim())
    setEditingId(null)
    setDraft('')
  }
  const cancelEdit = (): void => {
    setEditingId(null)
    setDraft('')
  }
  return (
    <div className='overflow-hidden rounded-xl border border-border bg-card'>
      <div className='flex items-center gap-1 px-2 py-1'>
        <button
          type='button'
          onClick={props.onToggle}
          aria-expanded={props.open}
          className='flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left text-sm text-foreground transition-colors hover:bg-muted/50'
        >
          <MessageCircleMoreIcon
            aria-hidden='true'
            className='size-4 shrink-0 text-muted-foreground'
          />
          <span className='truncate font-medium'>
            {props.messages.length} queued{' '}
            {props.messages.length === 1 ? 'message' : 'messages'}
          </span>
          {props.paused ? (
            <span
              title={props.paused.reason}
              className='shrink-0 rounded-sm bg-warning/15 px-1.5 py-0.5 text-xs text-warning'
            >
              Paused
            </span>
          ) : null}
          {props.open ? (
            <ChevronUpIcon
              aria-hidden='true'
              className='ml-auto size-4 shrink-0 text-muted-foreground'
            />
          ) : (
            <ChevronDownIcon
              aria-hidden='true'
              className='ml-auto size-4 shrink-0 text-muted-foreground'
            />
          )}
        </button>
        <button
          type='button'
          onClick={props.onSendAll}
          className='shrink-0 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
        >
          {props.paused ? 'Resume' : 'Send all'}
        </button>
      </div>
      {props.open ? (
        <div>
          <ul className='max-h-56 overflow-y-auto border-t border-border/60'>
            {props.messages.map((message) => (
              <QueuedMessageRow
                key={message.id}
                message={message}
                editing={editingId === message.id}
                draft={draft}
                disabled={props.disabled}
                onDraft={setDraft}
                onBeginEdit={() => beginEdit(message)}
                onSave={saveEdit}
                onCancel={cancelEdit}
                onDelete={() => props.onDelete(message.id)}
                onSend={() => props.onSend(message)}
              />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
