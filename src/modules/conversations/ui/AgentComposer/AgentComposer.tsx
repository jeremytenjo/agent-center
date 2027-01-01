import {
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
  type MutableRefObject,
  type ReactNode,
} from 'react'
import { PlusIcon } from 'lucide-react'
import { Button } from '../../../../components/ui/button'
import { Field, FieldLabel } from '../../../../components/ui/field'
import { AttachmentPreview } from '../AttachmentPreview/AttachmentPreview'
import { ComposerInput, type ComposerCommand } from '../ComposerInput/ComposerInput'
import type { AgentModelSettingsView } from '../../../../schemas/agentModel.schema'
import { cn } from 'cn'
import { useFileDrop } from './useFileDrop'
import { QueuedMessages } from './QueuedMessages/QueuedMessages'
import {
  ComposerModelControl,
  SendOrStopButton,
  SourceControlButton,
} from './ComposerControls/ComposerControls'
import type { ComposerQueuedMessage } from '../../lib/useConversationQueue/useConversationQueue'
import { normalizeChatImages } from '../../lib/normalizeChatImages/normalizeChatImages'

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
    /** Why the server holds the queue (Stop or a failed send), if it does. */
    paused?: { reason: string } | null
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

/** Attachments from the file picker, a paste or a drop, normalized before they are added. */
function useComposerFiles(props: AgentComposerProps) {
  const addFiles = (files: File[]): void => {
    void normalizeChatImages(files.filter(Boolean)).then((valid) => {
      if (valid.length > 0) props.onAddAttachments(valid)
    })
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
  const drop = useFileDrop({
    disabled: Boolean(props.composerDisabled || props.attachmentsDisabled),
    onFiles: addFiles,
  })
  return { addFiles, pasteAttachments, drop }
}

export function AgentComposer(props: AgentComposerProps) {
  const localFileInput = useRef<HTMLInputElement>(null)
  const fileInput = props.fileInputRef ?? localFileInput
  const isFull = props.variant === 'full'
  const { addFiles, pasteAttachments, drop } = useComposerFiles(props)
  const input = <ComposerTextInput composer={props} isFull={isFull} />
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
          paused={props.queued.paused ?? null}
          onToggle={props.queued.onToggle}
          onUpdate={props.queued.onUpdate}
          onDelete={props.queued.onDelete}
          onSend={props.queued.onSend}
          onSendAll={props.queued.onSendAll}
        />
      ) : null}
      {props.attachments.length ? (
        <ComposerAttachments composer={props} isFull={isFull} />
      ) : null}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
        onPaste={pasteAttachments}
        {...drop.handlers}
        onKeyDownCapture={(event) => composerKeyDown({ event, composer: props })}
        data-dragging={drop.dragging ? 'true' : undefined}
        className={cn(
          'flex flex-col gap-2 rounded-2xl border border-input bg-card p-2 transition-colors motion-reduce:transition-none',
          drop.dragging && 'border-ring bg-muted/50',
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
              title='Attach files or paste an image'
              disabled={props.composerDisabled}
              onClick={() => fileInput.current?.click()}
            >
              <PlusIcon />
            </Button>
          ) : null}
          {props.sourceControl?.visible ? (
            <SourceControlButton sourceControl={props.sourceControl} isFull={isFull} />
          ) : null}
          {props.leadingControls}
          <div className='ml-auto flex min-w-0 items-center gap-1'>
            {props.model ? <ComposerModelControl model={props.model} /> : null}
            <SendOrStopButton
              isFull={isFull}
              showStop={Boolean(
                props.stopAvailable &&
                props.onStop &&
                !props.value.trim() &&
                props.attachments.length === 0 &&
                !props.mentionedFiles?.length,
              )}
              stopping={props.stopping}
              sending={props.sending}
              sendDisabled={props.sendDisabled}
              onStop={props.onStop}
            />
          </div>
        </div>
      </form>
    </div>
  )
}

/** Escape stops an idle composer's agent; Cmd/Ctrl+Enter steers with the queue. */
function composerKeyDown(props: {
  event: KeyboardEvent<HTMLFormElement>
  composer: AgentComposerProps
}) {
  const { event, composer } = props
  if (
    event.key === 'Escape' &&
    composer.stopAvailable &&
    composer.onStop &&
    !composer.value.trim() &&
    composer.attachments.length === 0
  ) {
    event.preventDefault()
    composer.onStop()
  } else if (
    (event.metaKey || event.ctrlKey) &&
    event.key === 'Enter' &&
    composer.queued
  ) {
    event.preventDefault()
    composer.queued.onSteer()
  }
}

function ComposerTextInput(props: { composer: AgentComposerProps; isFull: boolean }) {
  const { composer, isFull } = props
  return (
    <ComposerInput
      id={isFull ? 'agent-message' : undefined}
      value={composer.value}
      onChange={composer.onChange}
      onCommand={composer.onCommand}
      suggestionsDisabled={composer.suggestionsDisabled}
      availableCommands={composer.availableCommands}
      mentionedFiles={composer.mentionedFiles}
      onMentionFile={composer.onMentionFile}
      onRemoveMention={composer.onRemoveMention}
      ariaLabel={composer.ariaLabel}
      placeholder={composer.placeholder}
      maxLength={composer.maxLength}
      textareaRef={composer.textareaRef}
      autoFocus={composer.autoFocus}
      disabled={composer.composerDisabled}
      className={
        isFull
          ? undefined
          : 'min-h-10 border-0 bg-transparent px-1 text-sm shadow-none focus-visible:ring-0'
      }
      wrapperClassName='w-full'
    />
  )
}

function ComposerAttachments(props: { composer: AgentComposerProps; isFull: boolean }) {
  const { composer, isFull } = props
  return (
    <ul className={isFull ? 'flex flex-col gap-1' : 'flex flex-wrap gap-1'}>
      {composer.attachments.map((file, index) => (
        <li key={`${file.name}-${index}`}>
          <AttachmentPreview
            file={file}
            onRemove={() => composer.onRemoveAttachment(index)}
            onReplace={(next) => composer.onReplaceAttachment(index, next)}
          />
        </li>
      ))}
    </ul>
  )
}
