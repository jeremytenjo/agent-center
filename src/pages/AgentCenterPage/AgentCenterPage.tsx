import { Button } from '../../components/ui/button'
import { EmptyState, ErrorState, Section } from '../../components/ui/Ui'
import { AgentComposer } from '../../modules/conversations/ui/AgentComposer/AgentComposer'
import { type ListedFeature } from './agentCenterTypes'
import {
  AgentCenterSkeleton,
  ConversationSkeleton,
} from './AgentCenterSkeletons/AgentCenterSkeletons'
import { useFeatureAgentSession } from './useFeatureAgentSession/useFeatureAgentSession'
import { useFeatureAgentActions } from './useFeatureAgentActions/useFeatureAgentActions'
import { useFeatureAgentThread } from './useFeatureAgentThread/useFeatureAgentThread'
import { LazySourceControlPanel } from '../../modules/sourceControl/ui/LazySourceControlPanel/LazySourceControlPanel'
import {
  AgentDetailsDialog,
  AgentNotices,
  ConversationStatus,
  DeleteAgentDialog,
  InitialMessagePreview,
  JumpToLatest,
  RunsSection,
  SourceControlToast,
} from './AgentCenterParts/AgentCenterParts'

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
    conversation,
    conversationError,
    atBottom,
    deliveryToast,
    sourceControlToast,
    setSourceControlToast,
    sourceControlPanel,
    sourceControlBasePath,
  } = featureAgentSession
  const { initialMessageSent, scrollToLatest } = featureAgentActions
  const { conversationThread, questionCard, composerProps, copyTranscript } =
    featureAgentThread

  if (!props.compact && !runs && error)
    return <ErrorState message={error} onRetry={() => void refresh()} />
  if (!props.compact && !runs) return <AgentCenterSkeleton compact={props.compact} />
  if (props.compact && selected)
    return (
      <>
        <div className='flex min-h-0 flex-1 flex-col gap-3'>
          <AgentNotices session={featureAgentSession} actions={featureAgentActions} />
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
                    <InitialMessagePreview message={props.initialMessage} />
                  ) : null,
              })}
              <div className='flex flex-col gap-2'>
                {!atBottom ? <JumpToLatest onClick={scrollToLatest} /> : null}
                {questionCard}
                <AgentComposer variant='compact' {...composerProps} />
              </div>
            </>
          )}
        </div>
        {deliveryToast}
        <SourceControlToast
          toast={sourceControlToast}
          onDismiss={() => setSourceControlToast(null)}
        />
        <LazySourceControlPanel
          {...sourceControlPanel.props}
          basePath={sourceControlBasePath}
        />
        <AgentDetailsDialog
          session={featureAgentSession}
          actions={featureAgentActions}
          copyTranscript={copyTranscript}
        />
        <DeleteAgentDialog session={featureAgentSession} actions={featureAgentActions} />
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
          {!props.compact ? <RunsSection session={featureAgentSession} /> : null}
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
                <ConversationStatus
                  compact={props.compact}
                  selected={selected}
                  conversation={conversation}
                />
                {conversationThread({
                  compact: false,
                  className: 'max-h-96 overflow-auto',
                })}
                {!atBottom ? <JumpToLatest onClick={scrollToLatest} /> : null}
                {questionCard}
                <AgentComposer variant='full' {...composerProps} />
              </div>
            )}
          </Section>
        </div>
      )}
      {deliveryToast}
      <SourceControlToast
        toast={sourceControlToast}
        onDismiss={() => setSourceControlToast(null)}
      />
      <LazySourceControlPanel
        {...sourceControlPanel.props}
        basePath={sourceControlBasePath}
      />
    </div>
  )
}
