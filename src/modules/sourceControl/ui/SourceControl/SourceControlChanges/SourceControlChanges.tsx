import { isMacOnlyMessage } from '../../../../../utils/api/api/api'
import { MacOnlyNotice } from '../../../../../components/ui/Ui'
import { cn } from 'cn'
import { ChangedFileList } from '../ChangedFileList/ChangedFileList'
import { CommitMessageForm } from '../CommitMessageForm/CommitMessageForm'
import { UnpushedCommits } from '../UnpushedCommits/UnpushedCommits'
import type {
  SourceControlBusy,
  SourceControlFeedback,
  SourceControlFile,
  SourceControlStatus,
} from '../useWorkingTree/useWorkingTree'

export type SourceControlChangesProps = {
  status: SourceControlStatus | null
  feedback: SourceControlFeedback | null
  busy: SourceControlBusy
  message: string
  onMessageChange: (message: string) => void
  activePath: string
  onOpenFile: (file: SourceControlFile) => void
  onGenerate: () => void
  onCommit: () => void
  onPush: () => void
  onDiscardAll: () => void
}

/** The Changes tab: action feedback, the commit form, changed files, and unpushed commits. */
export function SourceControlChanges(props: SourceControlChangesProps) {
  const { status, feedback } = props
  return (
    <div className='flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4'>
      {feedback?.kind === 'error' && isMacOnlyMessage(feedback.text) ? (
        <MacOnlyNotice />
      ) : feedback ? (
        <p
          role='status'
          className={cn(
            'text-xs',
            feedback.kind === 'error'
              ? 'text-destructive'
              : feedback.kind === 'success'
                ? 'text-success'
                : 'text-muted-foreground',
          )}
        >
          {feedback.text}
        </p>
      ) : null}
      {!status && props.busy === 'status' ? (
        <p className='text-xs text-muted-foreground'>Checking the working tree…</p>
      ) : null}
      {status && !status.isRepo ? (
        <div className='rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground'>
          This folder is not a Git repository.
        </div>
      ) : null}

      {status?.isRepo ? (
        <>
          <CommitMessageForm
            status={status}
            message={props.message}
            onMessageChange={props.onMessageChange}
            busy={props.busy}
            onGenerate={props.onGenerate}
            onCommit={props.onCommit}
            onPush={props.onPush}
          />
          <ChangedFileList
            files={status.files}
            changedFiles={status.changedFiles}
            activePath={props.activePath}
            disabled={Boolean(props.busy)}
            onOpen={props.onOpenFile}
            onDiscardAll={props.onDiscardAll}
          />
          <UnpushedCommits commits={status.commits} />
        </>
      ) : null}
    </div>
  )
}
