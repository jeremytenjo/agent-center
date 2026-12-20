import { useRef, useState } from 'react'
import type { ClipboardEvent, MutableRefObject, ReactNode } from 'react'
import { ContextMenu as ContextMenuPrimitive } from 'radix-ui'
import {
  ArrowUpIcon,
  CameraIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  GitBranchIcon,
  Loader2Icon,
  MessageSquareIcon,
  PencilIcon,
  PlusIcon,
  SettingsIcon,
  SparklesIcon,
  SquareIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react'

import { Button } from '../ui/button'
import { Field, FieldLabel } from '../ui/field'
import { AttachmentPreview } from '../AttachmentPreview/AttachmentPreview'
import { QueuedAttachments } from '../QueuedAttachments/QueuedAttachments'
import { AgentModelSelect } from '../AgentModelSelect/AgentModelSelect'
import { ComposerInput, type ComposerCommand } from '../ComposerInput/ComposerInput'
import type { AgentModelSettingsView } from '../../schemas/agentModel.schema'
import { cn } from '../../lib/utils'
import { withAgentCenterParams } from '../../lib/agentFeatureUrl'
import { useHostCapability } from '../../lib/host/hostCapabilities'
import { usePhoneLayout } from '../../lib/host/usePhoneLayout'
import { changedFilesLabel } from '../../lib/sourceControl/sourceControl'

export type ComposerQueuedMessage = { id: string; text: string; files: File[] }

export type ComposerSourceControl = {
  visible: boolean
  busy: boolean
  /** Changed file count, previewed in the source control menu. */
  changedFiles?: number
  onOpen: () => void
  onRefresh?: () => void
  onGeneratePush: () => void
}

export type ComposerModel = {
  settings: AgentModelSettingsView
  modelId?: string
  effort?: string
  disabled?: boolean
  triggerRef?: MutableRefObject<HTMLButtonElement | null>
  onChange: (modelId: string) => void
  onEffortChange: (effort: string) => void
}

type AgentComposerProps = {
  variant: 'compact' | 'full' | 'feature'
  value: string
  onChange: (value: string) => void
  onCommand: (command: ComposerCommand) => void
  mentionedFiles?: string[]
  onMentionFile?: (path: string) => void
  onRemoveMention?: (path: string) => void
  attachments: File[]
  attachmentsDisabled?: boolean
  suggestionsDisabled?: boolean
  availableCommands?: ComposerCommand[]
  onAddAttachments: (files: File[]) => void
  onRemoveAttachment: (index: number) => void
  onReplaceAttachment: (index: number, file: File) => void
  model?: ComposerModel | null
  sourceControl?: ComposerSourceControl | null
  /** Extra controls rendered after the attach and source control buttons. */
  leadingControls?: ReactNode
  queued?: {
    messages: ComposerQueuedMessage[]
    open: boolean
    disabled?: boolean
    onToggle: () => void
    onUpdate: (id: string, text: string) => void
    onDelete: (id: string) => void
    onSend: (message: ComposerQueuedMessage) => void
    onSendAll: () => void
    onSteer: () => void
  } | null
  onSend: () => void
  sendDisabled: boolean
  composerDisabled?: boolean
  sending?: boolean
  stopAvailable?: boolean
  stopping?: boolean
  onStop?: () => void
  autoFocus?: boolean
  textareaRef?: MutableRefObject<HTMLTextAreaElement | null>
  fileInputRef?: MutableRefObject<HTMLInputElement | null>
  placeholder?: string
  ariaLabel?: string
  maxLength?: number
}

function QueuedMessages(props: {
  messages: ComposerQueuedMessage[]
  open: boolean
  disabled: boolean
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
          <MessageSquareIcon
            aria-hidden='true'
            className='size-4 shrink-0 text-muted-foreground'
          />
          <span className='truncate font-medium'>
            {props.messages.length} queued{' '}
            {props.messages.length === 1 ? 'message' : 'messages'}
          </span>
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
          Send all
        </button>
      </div>
      {props.open ? (
        <div>
          <ul className='max-h-56 overflow-y-auto border-t border-border/60'>
            {props.messages.map((message) => (
              <li
                key={message.id}
                className='flex items-center gap-1.5 border-b border-border/40 px-2 py-1.5 last:border-b-0'
              >
                <QueuedAttachments files={message.files} />
                {editingId === message.id ? (
                  <>
                    <input
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      autoFocus
                      aria-label='Edit queued message'
                      className='min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40'
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          saveEdit()
                        } else if (event.key === 'Escape') {
                          event.preventDefault()
                          cancelEdit()
                        }
                      }}
                    />
                    <button
                      type='button'
                      aria-label='Save queued message'
                      title='Save queued message'
                      className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
                      onClick={saveEdit}
                    >
                      <CheckIcon className='size-3.5' />
                    </button>
                    <button
                      type='button'
                      aria-label='Cancel edit'
                      title='Cancel edit'
                      className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground'
                      onClick={cancelEdit}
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
                      onClick={() => beginEdit(message)}
                    >
                      <PencilIcon className='size-3.5' />
                    </button>
                    <button
                      type='button'
                      aria-label='Delete queued message'
                      title='Delete queued message'
                      className='rounded-md p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive'
                      onClick={() => props.onDelete(message.id)}
                    >
                      <Trash2Icon className='size-3.5' />
                    </button>
                    <button
                      type='button'
                      aria-label='Send queued message now'
                      title='Send queued message now'
                      disabled={props.disabled}
                      className='rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50'
                      onClick={() => props.onSend(message)}
                    >
                      <ArrowUpIcon className='size-3.5' />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          <p className='px-3 py-2 text-xs text-muted-foreground'>
            Cmd/Ctrl+Enter steers all queued messages
          </p>
        </div>
      ) : null}
    </div>
  )
}

export function AgentComposer(props: AgentComposerProps) {
  const localFileInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)
  const phone = usePhoneLayout()
  const fileInput = props.fileInputRef ?? localFileInput
  const canManageProviders = useHostCapability('providerAccounts')
  const isFull = props.variant === 'full'
  const input = (
    <ComposerInput
      id={isFull ? 'agent-message' : undefined}
      value={props.value}
      onChange={props.onChange}
      onCommand={props.onCommand}
      suggestionsDisabled={props.suggestionsDisabled}
      availableCommands={props.availableCommands}
      mentionedFiles={props.mentionedFiles}
      onMentionFile={props.onMentionFile}
      onRemoveMention={props.onRemoveMention}
      ariaLabel={props.ariaLabel}
      placeholder={props.placeholder}
      maxLength={props.maxLength}
      textareaRef={props.textareaRef}
      autoFocus={props.autoFocus}
      disabled={props.composerDisabled}
      className={
        isFull
          ? undefined
          : 'min-h-10 border-0 bg-transparent px-1 text-sm shadow-none focus-visible:ring-0'
      }
      wrapperClassName='w-full'
    />
  )
  const addFiles = (files: File[]): void => {
    const valid = files.filter(Boolean)
    if (valid.length > 0) props.onAddAttachments(valid)
  }
  const pasteAttachments = (event: ClipboardEvent<HTMLFormElement>): void => {
    if (props.composerDisabled || props.attachmentsDisabled) return
    const pasted = Array.from(event.clipboardData.files).map((file, index) =>
      file.name
        ? file
        : new File(
            [file],
            `pasted-${Date.now()}-${index + 1}.${file.type.split('/')[1] ?? 'png'}`,
            { type: file.type },
          ),
    )
    if (pasted.length === 0) return
    event.preventDefault()
    addFiles(pasted)
  }
  const submit = (): void => {
    if (props.sendDisabled) return
    props.onSend()
  }
  return (
    <div className='flex flex-col gap-2'>
      {props.queued ? (
        <QueuedMessages
          messages={props.queued.messages}
          open={props.queued.open}
          disabled={Boolean(props.queued.disabled)}
          onToggle={props.queued.onToggle}
          onUpdate={props.queued.onUpdate}
          onDelete={props.queued.onDelete}
          onSend={props.queued.onSend}
          onSendAll={props.queued.onSendAll}
        />
      ) : null}
      {props.attachments.length ? (
        <ul className={isFull ? 'flex flex-col gap-1' : 'flex flex-wrap gap-1'}>
          {props.attachments.map((file, index) => (
            <li key={`${file.name}-${index}`}>
              <AttachmentPreview
                file={file}
                onRemove={() => props.onRemoveAttachment(index)}
                onReplace={(next) => props.onReplaceAttachment(index, next)}
              />
            </li>
          ))}
        </ul>
      ) : null}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
        onPaste={pasteAttachments}
        onKeyDownCapture={(event) => {
          if (
            event.key === 'Escape' &&
            props.stopAvailable &&
            props.onStop &&
            !props.value.trim() &&
            props.attachments.length === 0
          ) {
            event.preventDefault()
            props.onStop()
          } else if (
            (event.metaKey || event.ctrlKey) &&
            event.key === 'Enter' &&
            props.queued
          ) {
            event.preventDefault()
            props.queued.onSteer()
          }
        }}
        className={cn(
          'flex flex-col gap-2 rounded-2xl border bg-card p-2',
          isFull ? 'border-input' : 'border-input',
        )}
      >
        {!props.attachmentsDisabled ? (
          <input
            ref={fileInput}
            type='file'
            multiple
            className='sr-only'
            tabIndex={-1}
            aria-label='Select attachments'
            disabled={props.composerDisabled}
            onChange={(event) => {
              addFiles(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
        ) : null}
        {phone && !props.attachmentsDisabled ? (
          <input
            ref={cameraInput}
            type='file'
            accept='image/*'
            capture='environment'
            className='sr-only'
            tabIndex={-1}
            aria-label='Capture photo'
            disabled={props.composerDisabled}
            onChange={(event) => {
              addFiles(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
        ) : null}
        {isFull ? (
          <Field>
            <FieldLabel htmlFor='agent-message'>Message agent</FieldLabel>
            {input}
          </Field>
        ) : (
          input
        )}
        <div
          className={cn(
            'flex items-center gap-1',
            (isFull || props.leadingControls) && 'flex-wrap',
            isFull && 'gap-2',
          )}
        >
          {!props.attachmentsDisabled ? (
            <Button
              type='button'
              size='icon'
              variant='secondary'
              className={isFull ? 'rounded-full' : 'rounded-full'}
              aria-label='Attach files'
              title='Attach files or paste an image (up to 5, 4 MB total)'
              disabled={props.composerDisabled}
              onClick={() => fileInput.current?.click()}
            >
              <PlusIcon />
            </Button>
          ) : null}
          {phone && !props.attachmentsDisabled ? (
            <Button
              type='button'
              size='icon'
              variant='ghost'
              className='rounded-full'
              aria-label='Take photo'
              disabled={props.composerDisabled}
              onClick={() => cameraInput.current?.click()}
            >
              <CameraIcon />
            </Button>
          ) : null}
          {props.sourceControl?.visible ? (
            <ContextMenuPrimitive.Root
              onOpenChange={(open) => {
                if (open) props.sourceControl?.onRefresh?.()
              }}
            >
              <ContextMenuPrimitive.Trigger asChild>
                <Button
                  type='button'
                  size={isFull ? 'sm' : 'icon'}
                  variant='ghost'
                  className={isFull ? 'gap-1' : 'rounded-full'}
                  aria-label='Source control'
                  title='Source control'
                  aria-busy={props.sourceControl.busy ? 'true' : undefined}
                  onClick={props.sourceControl.onOpen}
                >
                  {props.sourceControl.busy ? (
                    <Loader2Icon
                      className={isFull ? 'size-3.5 animate-spin' : 'animate-spin'}
                    />
                  ) : (
                    <GitBranchIcon className={isFull ? 'size-3.5' : undefined} />
                  )}
                  {isFull ? 'Source control' : null}
                </Button>
              </ContextMenuPrimitive.Trigger>
              <ContextMenuPrimitive.Portal>
                <ContextMenuPrimitive.Content
                  side='top'
                  sideOffset={6}
                  collisionPadding={8}
                  className='z-50 min-w-[272px] rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-xl'
                >
                  <ContextMenuPrimitive.Item
                    // An unknown count (before the first refresh) stays enabled.
                    disabled={
                      props.sourceControl.busy || props.sourceControl.changedFiles === 0
                    }
                    onSelect={props.sourceControl.onGeneratePush}
                    className='flex cursor-default items-center gap-2 rounded-lg px-2 py-2 text-sm outline-none select-none focus:bg-muted data-[disabled]:opacity-50'
                  >
                    <SparklesIcon
                      aria-hidden='true'
                      className='size-3.5 shrink-0 text-muted-foreground'
                    />
                    <span>Generate + Push Commit</span>
                    <span className='ml-auto pl-3 text-xs tabular-nums text-muted-foreground'>
                      {changedFilesLabel(props.sourceControl.changedFiles)}
                    </span>
                  </ContextMenuPrimitive.Item>
                </ContextMenuPrimitive.Content>
              </ContextMenuPrimitive.Portal>
            </ContextMenuPrimitive.Root>
          ) : null}
          {props.leadingControls}
          <div className='ml-auto flex min-w-0 items-center gap-1'>
            {props.model &&
            !props.model.settings.models.some((model) => model.enabled) ? (
              canManageProviders ? (
                <Button asChild size='sm' variant='outline' className='rounded-full'>
                  <a href={withAgentCenterParams('#/agent-center/settings/general')}>
                    <SettingsIcon data-icon='inline-start' />
                    Set up AI provider
                  </a>
                </Button>
              ) : (
                <span className='px-2 text-xs text-muted-foreground'>
                  Set up AI provider on Mac
                </span>
              )
            ) : props.model ? (
              <AgentModelSelect
                className='shrink'
                models={props.model.settings.models}
                defaultModelId={props.model.settings.defaultModelId}
                modelId={props.model.modelId}
                providerDefaults={props.model.settings.providerDefaults}
                disabled={props.model.disabled}
                triggerRef={props.model.triggerRef}
                effort={props.model.effort}
                onEffortChange={props.model.onEffortChange}
                onChange={props.model.onChange}
              />
            ) : null}
            {props.stopAvailable &&
            props.onStop &&
            !props.value.trim() &&
            props.attachments.length === 0 &&
            !props.mentionedFiles?.length ? (
              <Button
                type='button'
                size={isFull ? 'default' : 'icon'}
                className={isFull ? undefined : 'rounded-full'}
                aria-label='Stop agent'
                title='Stop agent'
                disabled={props.stopping}
                onClick={props.onStop}
              >
                {isFull ? (
                  props.stopping ? (
                    'Stopping…'
                  ) : (
                    'Stop'
                  )
                ) : props.stopping ? (
                  <Loader2Icon className='animate-spin' />
                ) : (
                  <SquareIcon className='size-3.5 fill-current' />
                )}
              </Button>
            ) : (
              <Button
                type='submit'
                size={isFull ? 'default' : 'icon'}
                className={isFull ? undefined : 'rounded-full'}
                aria-label={isFull ? undefined : 'Send message'}
                disabled={props.sendDisabled}
              >
                {isFull ? (
                  'Send'
                ) : props.sending ? (
                  <Loader2Icon className='animate-spin' />
                ) : (
                  <ArrowUpIcon />
                )}
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  )
}
