import { CircleAlertIcon, CircleCheckIcon } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { SwipeableToast } from '@agent-center/components/ui/SwipeableToast/SwipeableToast'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/ui/alert-dialog'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog'
import { EmptyState, ErrorState, Section, StatusBadge } from '../../components/ui/Ui'
import { LazySourceControlPanel } from '@agent-center/modules/sourceControl/ui/LazySourceControlPanel/LazySourceControlPanel'
import { AgentComposer } from '@agent-center/modules/conversations/ui/AgentComposer/AgentComposer'
import { type ListedFeature } from './agentCenterTypes'
import { MergeReviewPanel } from './MergeReviewPanel/MergeReviewPanel'
import {
  AgentCenterSkeleton,
  ConversationSkeleton,
} from './AgentCenterSkeletons/AgentCenterSkeletons'

import { useFeatureAgentSession } from './useFeatureAgentSession/useFeatureAgentSession'
import { useFeatureAgentActions } from './useFeatureAgentActions/useFeatureAgentActions'
import { useFeatureAgentThread } from './useFeatureAgentThread/useFeatureAgentThread'

export type AgentCenterPageProps = {
  selectedFeature?: ListedFeature | null
  selectionVersion?: number
  compact?: boolean
  initialAgentId?: string | null
  initialMessage?: { id: string; text: string; files: File[] } | null
  onInitialMessageSent?: () => void
}

export function AgentCenterPage(props: AgentCenterPageProps) {
  const featureAgentSession = useFeatureAgentSession(props)
  const featureAgentActions = useFeatureAgentActions({ page: props, featureAgentSession })
  const featureAgentThread = useFeatureAgentThread({
    featureAgentSession,
    featureAgentActions,
  })
  const {
    runs,
    error,
    refresh,
    selected,
    agentError,
    agentActionError,
    agentModelSettingsError,
    agentModelSettings,
    selectedAgentId,
    conversation,
    conversationError,
    atBottom,
    deliveryToast,
    sourceControlToast,
    setSourceControlToast,
    sourceControlPanel,
    sourceControlBasePath,
    agentDialogMode,
    setAgentDialogMode,
    agentFormError,
    savingAgent,
    setAgentFormError,
    setDeleteAgentOpen,
    deleteAgentOpen,
    setSelected,
  } = featureAgentSession
  const {
    enabledModels,
    initialMessageSent,
    scrollToLatest,
    selectedAgent,
    removeAgent,
  } = featureAgentActions
  const { conversationThread, questionCard, composerProps, copyTranscript } =
    featureAgentThread

  if (!props.compact && !runs && error)
    return <ErrorState message={error} onRetry={() => void refresh()} />
  if (!props.compact && !runs) return <AgentCenterSkeleton compact={props.compact} />
  if (props.compact && selected)
    return (
      <>
        <div className='flex min-h-0 flex-1 flex-col gap-3'>
          {agentError || agentActionError ? (
            <div className='border-b border-border pb-2.5'>
              <p role='alert' className='text-xs text-destructive'>
                Agents unavailable: {agentError ?? agentActionError}
              </p>
            </div>
          ) : null}
          {agentModelSettingsError ? (
            <p role='alert' className='text-xs text-destructive'>
              Provider settings unavailable: {agentModelSettingsError}
            </p>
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
            <MergeReviewPanel featureId={selected.featureId} agentId={selectedAgentId} />
          ) : null}
          {!conversation && conversationError ? (
            <p role='alert' className='text-sm text-destructive'>
              Unable to open the agent: {conversationError}
            </p>
          ) : !conversation ? (
            <ConversationSkeleton compact={props.compact} />
          ) : (
            <>
              {conversationThread({
                compact: true,
                className: 'min-h-0 flex-1 gap-4 overflow-x-hidden overflow-y-auto py-1',
                before:
                  props.initialMessage && !initialMessageSent.current ? (
                    <div className='ml-auto max-w-[85%] rounded-2xl bg-muted px-3 py-2 text-xs'>
                      <span className='sr-only'>You: </span>
                      <p className='whitespace-pre-wrap break-words'>
                        {props.initialMessage.text || 'Attached files'}
                      </p>
                      {props.initialMessage.files.length ? (
                        <p className='mt-1 text-[11px] opacity-70'>
                          {props.initialMessage.files.map((file) => file.name).join(', ')}
                        </p>
                      ) : null}
                    </div>
                  ) : null,
              })}
              <div className='flex flex-col gap-2'>
                {!atBottom ? (
                  <div className='flex justify-center'>
                    <Button
                      type='button'
                      size='sm'
                      variant='outline'
                      className='rounded-full shadow-sm'
                      onClick={scrollToLatest}
                    >
                      Jump to latest
                    </Button>
                  </div>
                ) : null}
                {questionCard}
                <AgentComposer variant='compact' {...composerProps} />
              </div>
            </>
          )}
        </div>
        {deliveryToast}
        {sourceControlToast ? (
          <div className='pointer-events-none fixed right-4 bottom-4 z-[60] flex justify-end'>
            <SwipeableToast
              className='flex cursor-pointer items-start gap-2'
              onClick={() => setSourceControlToast(null)}
              onDismiss={() => setSourceControlToast(null)}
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
        ) : null}
        <LazySourceControlPanel
          {...sourceControlPanel.props}
          basePath={sourceControlBasePath}
        />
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
            {agentFormError ? (
              <p role='alert' className='text-sm text-destructive'>
                {agentFormError}
              </p>
            ) : null}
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
            {agentFormError ? (
              <p role='alert' className='text-sm text-destructive'>
                {agentFormError}
              </p>
            ) : null}
            <AlertDialogFooter>
              <AlertDialogCancel disabled={savingAgent}>Cancel</AlertDialogCancel>
              <AlertDialogAction
                disabled={savingAgent}
                onClick={() => void removeAgent()}
              >
                {savingAgent ? 'Deleting…' : 'Delete agent'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
    )
  if (!runs) return <AgentCenterSkeleton compact={props.compact} />
  return (
    <div className='flex flex-col gap-6'>
      {!props.compact ? (
        <header className='flex items-start justify-between gap-3'>
          <div>
            <h1 className='text-3xl font-medium'>Agents</h1>
            <p className='text-sm text-muted-foreground'>
              Feature agents and their conversations
            </p>
          </div>
          <Button asChild variant='outline' size='sm'>
            <a href='#/agent-center/settings/general'>Provider settings</a>
          </Button>
        </header>
      ) : null}
      {error ? <ErrorState message={error} onRetry={() => void refresh()} /> : null}
      {runs.length === 0 && !selected ? (
        <EmptyState
          title='Select a feature'
          body='Open Agents to choose a feature conversation.'
        />
      ) : (
        <div
          className={props.compact ? 'flex flex-col gap-4' : 'grid gap-4 lg:grid-cols-2'}
        >
          {!props.compact ? (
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
          ) : null}
          <Section
            title={
              selected
                ? `${selected.featureTitle}${selected.taskId ? ` · ${selected.taskId}` : ''}`
                : 'Conversation'
            }
          >
            {!selected ? (
              <p className='text-sm text-muted-foreground'>
                Select a run to see its conversation.
              </p>
            ) : !conversation && conversationError ? (
              <p role='alert' className='text-sm text-destructive'>
                Unable to open the agent: {conversationError}
              </p>
            ) : !conversation ? (
              <ConversationSkeleton compact={props.compact} />
            ) : (
              <div className='flex flex-col gap-4'>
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
                {conversationThread({
                  compact: false,
                  className: 'max-h-96 overflow-auto',
                })}
                {!atBottom ? (
                  <div className='flex justify-center'>
                    <Button
                      type='button'
                      size='sm'
                      variant='outline'
                      className='rounded-full shadow-sm'
                      onClick={scrollToLatest}
                    >
                      Jump to latest
                    </Button>
                  </div>
                ) : null}
                {questionCard}
                <AgentComposer variant='full' {...composerProps} />
              </div>
            )}
          </Section>
        </div>
      )}
      {deliveryToast}
      {sourceControlToast ? (
        <div className='pointer-events-none fixed right-4 bottom-4 z-[60] flex justify-end'>
          <SwipeableToast
            className='flex cursor-pointer items-start gap-2'
            onClick={() => setSourceControlToast(null)}
            onDismiss={() => setSourceControlToast(null)}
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
      ) : null}
      <LazySourceControlPanel
        {...sourceControlPanel.props}
        basePath={sourceControlBasePath}
      />
    </div>
  )
}
