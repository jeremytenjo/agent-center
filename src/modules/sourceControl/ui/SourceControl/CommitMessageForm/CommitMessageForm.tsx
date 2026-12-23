import { useId, type ComponentType, type ReactNode } from 'react'
import { CheckIcon, RefreshCwIcon, SparklesIcon, UploadIcon } from 'lucide-react'

import { Button } from '../../../../../components/ui/button'
import type {
  SourceControlBusy,
  SourceControlStatus,
} from '../useWorkingTree/useWorkingTree'

export type CommitMessageFormProps = {
  status: SourceControlStatus
  message: string
  onMessageChange: (message: string) => void
  busy: SourceControlBusy
  onGenerate: () => void
  onCommit: () => void
  onPush: () => void
}

/** The commit message with Generate, then Commit and, when ahead of upstream, Push. */
export function CommitMessageForm(props: CommitMessageFormProps) {
  const messageId = useId()
  const { status, busy } = props
  const disabled = Boolean(busy)
  const canCommit = status.changedFiles > 0 && Boolean(props.message.trim()) && !busy
  const canPush = Boolean(status.upstream) && status.ahead > 0 && !busy
  const fileCount =
    status.changedFiles > 0
      ? `${status.changedFiles} ${status.changedFiles === 1 ? 'file' : 'files'}`
      : ''

  return (
    <div className='flex flex-col gap-1.5'>
      <div className='flex items-center justify-between gap-2'>
        <label htmlFor={messageId} className='text-xs font-medium text-muted-foreground'>
          Commit message
        </label>
        <Button
          type='button'
          variant='ghost'
          size='sm'
          className='h-7 gap-1 px-1.5 text-xs'
          disabled={disabled || status.changedFiles === 0}
          onClick={props.onGenerate}
        >
          <BusyLabel
            busy={busy === 'generate'}
            busyText='Generating…'
            icon={SparklesIcon}
          >
            Generate
          </BusyLabel>
        </Button>
      </div>
      <textarea
        id={messageId}
        value={props.message}
        onChange={(event) => props.onMessageChange(event.target.value)}
        disabled={disabled}
        rows={3}
        placeholder='Describe the changes…'
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault()
            props.onCommit()
          }
        }}
        className='min-h-20 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50'
      />
      <div className='flex flex-col gap-2 sm:flex-row'>
        <Button
          type='button'
          className='flex-1 gap-1'
          disabled={!canCommit}
          onClick={props.onCommit}
        >
          <BusyLabel busy={busy === 'commit'} busyText='Committing…' icon={CheckIcon}>
            Commit {fileCount}
          </BusyLabel>
        </Button>
        {status.upstream && status.ahead > 0 ? (
          <Button
            type='button'
            variant='outline'
            className='flex-1 gap-1'
            disabled={!canPush}
            onClick={props.onPush}
          >
            <BusyLabel busy={busy === 'push'} busyText='Pushing…' icon={UploadIcon}>
              Push {status.ahead}
            </BusyLabel>
          </Button>
        ) : null}
      </div>
    </div>
  )
}

/** A button label that swaps its icon for a spinner while the action runs. */
function BusyLabel(props: {
  busy: boolean
  busyText: string
  icon: ComponentType<{ className?: string }>
  children: ReactNode
}) {
  const Icon = props.icon
  return props.busy ? (
    <>
      <RefreshCwIcon className='size-3 animate-spin' />
      {props.busyText}
    </>
  ) : (
    <>
      <Icon className='size-3' />
      {props.children}
    </>
  )
}
