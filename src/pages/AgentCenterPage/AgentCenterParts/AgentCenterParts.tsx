import { CircleAlertIcon, CircleCheckIcon } from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { ErrorMessage } from '../../../components/ui/ErrorMessage/ErrorMessage'
import { SwipeableToast } from '../../../components/ui/SwipeableToast/SwipeableToast'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog'
import { Section, StatusBadge } from '../../../components/ui/Ui'
import { MergeReviewPanel } from '../MergeReviewPanel/MergeReviewPanel'
import { PendingActionsPanel } from '../PendingActionsPanel/PendingActionsPanel'
import { SectionErrorBoundary } from '../../../components/ui/SectionErrorBoundary/SectionErrorBoundary'
import type { useFeatureAgentSession } from '../useFeatureAgentSession/useFeatureAgentSession'
import type { useFeatureAgentActions } from '../useFeatureAgentActions/useFeatureAgentActions'

type Session = ReturnType<typeof useFeatureAgentSession>
type Actions = ReturnType<typeof useFeatureAgentActions>
type SourceControlToastValue = NonNullable<Session['sourceControlToast']>

export function SourceControlToast(props: {
  toast: SourceControlToastValue | null
  onDismiss: () => void
}) {
  const sourceControlToast = props.toast
  if (!sourceControlToast) return null
  return (
    <div className='pointer-events-none fixed right-4 bottom-4 z-[60] flex justify-end'>
      <SwipeableToast
        className='flex cursor-pointer items-start gap-2'
        onClick={props.onDismiss}
        onDismiss={props.onDismiss}
      >
        {sourceControlToast.ok ? (
          <CircleCheckIcon
            aria-hidden='true'
            className='mt-0.5 size-3.5 shrink-0 text-success'
          />
        ) : (
          <CircleAlertIcon
            aria-hidden='true'
            className='mt-0.5 size-3.5 shrink-0 text-destructive'
          />
        )}
        <div className='flex min-w-0 flex-col gap-0.5'>
          <span className='whitespace-pre-line break-words'>
            {sourceControlToast.text}
          </span>
          {sourceControlToast.preview ? (
            <span
              className='max-w-full truncate text-[11px] text-muted-foreground'
              title={sourceControlToast.preview}
            >
              {sourceControlToast.preview}
            </span>
          ) : null}
        </div>
      </SwipeableToast>
    </div>
  )
}

export function JumpToLatest(props: { onClick: () => void }) {
  return (
    <div className='flex justify-center'>
      <Button
        type='button'
        size='sm'
        variant='outline'
        className='rounded-full shadow-sm'
        onClick={props.onClick}
      >
        Jump to latest
      </Button>
    </div>
  )
}

/** Why agents or models are unavailable, and the merge review of the open agent. */
export function AgentNotices(props: { session: Session; actions: Actions }) {
  const { agentError, agentActionError, agentModelSettingsError, agentModelSettings } =
    props.session
  const { selected, selectedAgentId } = props.session
  const { enabledModels } = props.actions
  return (
    <>
      {agentError || agentActionError ? (
        <div className='border-b border-border pb-2.5'>
          <ErrorMessage
            size='sm'
            message={`Agents unavailable: ${agentError ?? agentActionError}`}
          />
        </div>
      ) : null}
      {agentModelSettingsError ? (
        <ErrorMessage
          size='sm'
          message={`Provider settings unavailable: ${agentModelSettingsError}`}
        />
      ) : null}
      {agentModelSettings && enabledModels.length === 0 ? (
        <p className='text-xs text-muted-foreground'>
          No models are enabled.{' '}
          <a
            className='underline underline-offset-2'
            href='#/agent-center/settings/general'
          >
            Open provider settings
          </a>
          .
        </p>
      ) : null}
      {selected && selected.id === 'feature' && selectedAgentId ? (
        <>
          <SectionErrorBoundary
            label='Pending actions'
            resetKey={`${selected.featureId}:${selectedAgentId}`}
          >
            <PendingActionsPanel
              featureId={selected.featureId}
              agentId={selectedAgentId}
            />
          </SectionErrorBoundary>
          <MergeReviewPanel featureId={selected.featureId} agentId={selectedAgentId} />
        </>
      ) : null}
    </>
  )
}

export function InitialMessagePreview(props: {
  message: { text: string; files: File[] }
}) {
  return (
    <div className='ml-auto max-w-[85%] rounded-2xl bg-muted px-3 py-2 text-xs'>
      <span className='sr-only'>You: </span>
      <p className='whitespace-pre-wrap break-words'>
        {props.message.text || 'Attached files'}
      </p>
      {props.message.files.length ? (
        <p className='mt-1 text-[11px] opacity-70'>
          {props.message.files.map((file) => file.name).join(', ')}
        </p>
      ) : null}
    </div>
  )
}

export function AgentDetailsDialog(props: {
  session: Session
  actions: Actions
  copyTranscript: () => Promise<void>
}) {
  const { agentDialogMode, setAgentDialogMode, agentFormError, savingAgent } =
    props.session
  const { setAgentFormError, setDeleteAgentOpen, conversation } = props.session
  const { selectedAgent } = props.actions
  const { copyTranscript } = props
  return (
    <Dialog
      open={agentDialogMode !== null}
      onOpenChange={(open) => {
        if (!open) setAgentDialogMode(null)
      }}
    >
      <DialogContent className='max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>Agent details</DialogTitle>
          <DialogDescription>
            Copy the transcript or remove this agent. Rename it from its sidebar row.
          </DialogDescription>
          {selectedAgent?.worktreeBranch ? (
            <p className='text-xs text-muted-foreground'>
              Worktree{' '}
              <code className='rounded-lg bg-muted px-1 py-0.5 text-[11px]'>
                {selectedAgent.worktreeBranch}
              </code>
            </p>
          ) : null}
        </DialogHeader>
        {agentFormError ? <ErrorMessage message={agentFormError} /> : null}
        <DialogFooter className='sm:justify-between'>
          <div className='flex gap-2'>
            <Button
              type='button'
              variant='outline'
              disabled={!conversation}
              onClick={() => void copyTranscript()}
            >
              Copy transcript
            </Button>
            <Button
              type='button'
              variant='destructive'
              disabled={savingAgent}
              onClick={() => {
                setAgentDialogMode(null)
                setAgentFormError(null)
                setDeleteAgentOpen(true)
              }}
            >
              Delete agent
            </Button>
          </div>
          <Button
            variant='outline'
            disabled={savingAgent}
            onClick={() => setAgentDialogMode(null)}
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function DeleteAgentDialog(props: { session: Session; actions: Actions }) {
  const { deleteAgentOpen, setDeleteAgentOpen, agentFormError, savingAgent } =
    props.session
  const { selectedAgent, removeAgent } = props.actions
  return (
    <AlertDialog open={deleteAgentOpen} onOpenChange={setDeleteAgentOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Delete {selectedAgent?.name ?? 'this agent'}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            This removes the agent and its chat history from Agent Center. Existing
            task-run history stays available.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {agentFormError ? <ErrorMessage message={agentFormError} /> : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={savingAgent}>Cancel</AlertDialogCancel>
          <AlertDialogAction disabled={savingAgent} onClick={() => void removeAgent()}>
            {savingAgent ? 'Deleting…' : 'Delete agent'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function RunsSection(props: { session: Session }) {
  const { selected, setSelected } = props.session
  const runs = props.session.runs ?? []
  return (
    <Section title='Runs'>
      {runs.length === 0 ? (
        <p className='text-sm text-muted-foreground'>No task runs yet.</p>
      ) : (
        <div className='flex flex-col gap-2'>
          {runs.map((run) => (
            <Button
              key={run.id}
              variant={selected?.id === run.id ? 'secondary' : 'outline'}
              className='h-auto justify-between gap-3 py-3 text-left'
              onClick={() => setSelected(run)}
            >
              <span className='flex flex-col'>
                <span>
                  {run.featureTitle} · {run.taskId}
                </span>
                <span className='text-xs text-muted-foreground'>
                  {run.taskTitle} · {new Date(run.startedAt).toLocaleString()}
                </span>
              </span>
              <StatusBadge status={run.status} />
            </Button>
          ))}
        </div>
      )}
    </Section>
  )
}

/** The run's state, task and links above the conversation. */
export function ConversationStatus(props: {
  compact?: boolean
  selected: NonNullable<Session['selected']>
  conversation: NonNullable<Session['conversation']>
}) {
  const { selected, conversation } = props
  return (
    <>
      {props.compact ? (
        <div className='flex flex-col gap-1 text-xs text-muted-foreground'>
          <span>
            {conversation.historyError || conversation.runtimeError
              ? 'Agent unavailable'
              : conversation.approval
                ? 'Waiting for approval'
                : conversation.busy
                  ? 'Agent responding'
                  : 'Agent available'}
          </span>
          {conversation.run.taskId ? (
            <span>
              Task: {conversation.run.taskId} · {conversation.run.status}
            </span>
          ) : (
            <span>No task run yet</span>
          )}
          <a
            className='w-fit underline'
            href={`#/features/${encodeURIComponent(selected.featureId)}/summary`}
          >
            Open feature
          </a>
        </div>
      ) : null}
      {selected.taskId ? (
        <a
          className='text-sm underline'
          href={`#/features/${encodeURIComponent(selected.featureId)}/tasks?task=${encodeURIComponent(selected.taskId)}`}
        >
          Open task
        </a>
      ) : null}
      {selected.taskId ? (
        <div className='flex flex-wrap items-center gap-2'>
          <StatusBadge status={conversation.run.status} />
          <span className='text-xs text-muted-foreground'>
            Started {new Date(conversation.run.startedAt).toLocaleString()}
            {conversation.run.finishedAt
              ? ` · Finished ${new Date(conversation.run.finishedAt).toLocaleString()}`
              : ''}
          </span>
        </div>
      ) : null}
    </>
  )
}
