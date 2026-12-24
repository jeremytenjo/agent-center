import {
  ChevronRightIcon,
  CircleAlertIcon,
  ExternalLinkIcon,
  FolderGit2Icon,
} from 'lucide-react'
import { useHandoffRunExecution } from '../../../../lib/useHandoffs/useHandoffs'
import { type ConversationItem } from '../../../../../conversations/lib/useConversation/useConversation'
import { openConversation } from '../../../../../conversations/lib/openConversation/openConversation'
import type { HandoffView } from '../../../../../../schemas/handoffView.schema'
import { AnsweredQuestionLines } from '../../../../../conversations/ui/AgentInteractionCards/AgentInteractionCards'
import { MessageText } from '../../../../../conversations/ui/ConversationMessage/MessageText/MessageText'
import { ConversationActivity } from '../../../../../conversations/ui/ConversationActivity/ConversationActivity'
import { Button } from '../../../../../../components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../../components/ui/collapsible'
import { Skeleton } from '../../../../../../components/ui/skeleton'
import { ConversationLink } from '../../ConversationLink/ConversationLink'
import { StatusText } from '../../StatusText/StatusText'
import {
  formatDuration,
  formatTime,
  runStatusLabels,
} from '../../utils/handoffLabels/handoffLabels'
import type { ExecutionSelection } from '../../utils/resolveExecutionSelection/resolveExecutionSelection'

type RunExecution = NonNullable<ReturnType<typeof useHandoffRunExecution>['data']>
type HandoffRun = HandoffView['runs'][number]

export function NoRunYet(props: { selection: ExecutionSelection }) {
  const { selection } = props
  return (
    <div className='flex min-w-0 flex-col gap-3' data-testid='handoff-live-output'>
      <p className='text-xs text-muted-foreground'>
        No execution attempt has started for{' '}
        {selection.revision ? `Revision ${selection.revision.revision}` : 'this handoff'}{' '}
        yet.
      </p>
      {selection.revision ? (
        <div className='rounded-md bg-muted/40 p-2 text-xs'>
          <div className='mb-1 text-[11px] font-medium text-muted-foreground'>
            Pending instructions (Revision {selection.revision.revision})
          </div>
          <MessageText
            text={selection.revision.instructions}
            featureId=''
            agentId={null}
          />
        </div>
      ) : null}
    </div>
  )
}

export function RunSummary(props: {
  view: HandoffView
  run: HandoffRun
  attemptNumber: number
  execution: RunExecution | null
  now: number
  onOpenArtifacts: () => void
}) {
  const { run, execution, now } = props
  const destination = props.view.conversations[run.destinationConversationId]
  const runStatus = runStatusLabels[run.status]
  return (
    <div className='flex flex-col gap-1.5 rounded-md border border-border/70 bg-muted/20 p-2 text-[11px]'>
      <div className='flex flex-wrap items-center gap-x-2 gap-y-1'>
        <span className='font-semibold'>
          Attempt {props.attemptNumber} · Rev {run.revision}
        </span>
        <StatusText label={runStatus.label} tone={runStatus.tone} />
        {execution?.live ? (
          <span className='rounded-lg bg-info/15 px-1.5 py-0.5 text-[10px] font-medium text-info'>
            Live
          </span>
        ) : (
          <span className='text-muted-foreground'>Historical</span>
        )}
        <span className='ml-auto flex items-center gap-1'>
          <Button
            type='button'
            size='sm'
            variant='ghost'
            className='h-6 px-1.5 text-[11px]'
            onClick={props.onOpenArtifacts}
          >
            <FolderGit2Icon data-icon='inline-start' aria-hidden />
            Artifacts
          </Button>
          {destination?.exists ? (
            <Button
              type='button'
              size='sm'
              variant='outline'
              className='h-6 px-1.5 text-[11px]'
              onClick={() =>
                openConversation({ conversationId: run.destinationConversationId })
              }
            >
              <ExternalLinkIcon data-icon='inline-start' aria-hidden />
              Open implementation conversation
            </Button>
          ) : null}
        </span>
      </div>

      <dl className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5'>
        <dt className='text-muted-foreground'>Agent</dt>
        <dd className='min-w-0'>
          <ConversationLink conversation={destination} />
        </dd>
        {execution?.modelId || destination?.modelId ? (
          <>
            <dt className='text-muted-foreground'>Model</dt>
            <dd className='truncate'>
              {execution?.modelId ?? destination?.modelId}
              {execution?.runtime ? ` (${execution.runtime})` : ''}
            </dd>
          </>
        ) : null}
        <dt className='text-muted-foreground'>Started</dt>
        <dd>
          {formatTime({ value: run.startedAt ?? run.createdAt }).text}
          {run.startedAt
            ? ` · ${
                formatDuration({
                  ms:
                    (run.completedAt ? Date.parse(run.completedAt) : now) -
                    Date.parse(run.startedAt),
                }).text
              }`
            : ''}
        </dd>
        {run.workspaceBranch ? (
          <>
            <dt className='text-muted-foreground'>Branch</dt>
            <dd className='truncate font-mono'>{run.workspaceBranch}</dd>
          </>
        ) : null}
        {run.baseCommitSha ? (
          <>
            <dt className='text-muted-foreground'>Commits</dt>
            <dd className='truncate font-mono'>
              {run.baseCommitSha.slice(0, 7)}
              {run.headCommitSha && run.headCommitSha !== run.baseCommitSha
                ? `..${run.headCommitSha.slice(0, 7)}`
                : ''}
            </dd>
          </>
        ) : null}
      </dl>
    </div>
  )
}

export function LiveOutputSkeleton() {
  return (
    <div
      className='flex flex-col gap-2'
      role='status'
      aria-label='Loading execution output'
    >
      <Skeleton aria-hidden='true' className='h-3.5 w-44' />
      <div
        aria-hidden='true'
        className='flex flex-col gap-1.5 rounded-md border border-border/60 bg-card/40 p-2'
      >
        <div className='flex items-center justify-between gap-2'>
          <Skeleton className='h-3 w-36' />
          <Skeleton className='h-3 w-12' />
        </div>
        <Skeleton className='h-3.5 w-full' />
        <Skeleton className='h-3.5 w-5/6' />
        <Skeleton className='h-3.5 w-2/3' />
      </div>
      <div aria-hidden='true' className='flex flex-col gap-1.5'>
        <Skeleton className='h-3.5 w-40' />
        <Skeleton className='h-7 w-full rounded-md' />
        <Skeleton className='h-7 w-full rounded-md' />
      </div>
    </div>
  )
}

export function ExecutionTurn(props: { turn: RunExecution['turns'][number] }) {
  const { turn } = props
  if (turn.kind === 'instructions') {
    return (
      <Collapsible key={turn.id}>
        <CollapsibleTrigger className='group flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground hover:underline'>
          <ChevronRightIcon
            aria-hidden
            className='size-3 transition-transform group-data-[state=open]:rotate-90'
          />
          Dispatched instructions · {formatTime({ value: turn.createdAt }).text}
        </CollapsibleTrigger>
        <CollapsibleContent className='mt-1 rounded-md bg-muted/40 p-2 text-xs'>
          <MessageText text={turn.text} featureId='' agentId={null} />
        </CollapsibleContent>
      </Collapsible>
    )
  }
  if (turn.kind === 'report_request') {
    return (
      <p
        key={turn.id}
        className='rounded-md bg-muted/40 p-2 text-[11px] text-muted-foreground'
      >
        {formatTime({ value: turn.createdAt }).text} · Agent Center requested the
        structured implementation report.
      </p>
    )
  }
  if (turn.kind === 'clarification_response') {
    return (
      <div
        key={turn.id}
        data-testid='handoff-execution-clarification-answer'
        className='rounded-md border border-success/30 bg-success/5 p-2 text-xs'
      >
        <div className='mb-1 flex items-center justify-between text-[10px] text-muted-foreground'>
          <span>Answer from the Manager · same attempt continues</span>
          <span>{formatTime({ value: turn.createdAt }).text}</span>
        </div>
        {turn.answers?.length ? (
          <AnsweredQuestionLines answers={turn.answers} />
        ) : (
          <MessageText text={turn.text} featureId='' agentId={null} />
        )}
      </div>
    )
  }
  if (turn.kind === 'answer' && turn.answers?.length) {
    return (
      <div key={turn.id} className='rounded-md border border-border/60 p-2'>
        <AnsweredQuestionLines answers={turn.answers} />
      </div>
    )
  }
  if (turn.kind === 'error') {
    return (
      <div
        key={turn.id}
        role='alert'
        className='rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs text-destructive'
      >
        <MessageText text={turn.text} featureId='' agentId={null} />
      </div>
    )
  }
  return (
    <div
      key={turn.id}
      data-testid='handoff-execution-response'
      className='rounded-md border border-border/60 bg-card/40 p-2 text-xs'
    >
      <div className='mb-1 flex items-center justify-between text-[10px] text-muted-foreground'>
        <span>Implementation agent response</span>
        <span>{formatTime({ value: turn.createdAt }).text}</span>
      </div>
      <MessageText text={turn.text} featureId='' agentId={null} />
    </div>
  )
}

export function ExecutionActivities(props: {
  items: ConversationItem[]
  truncated: boolean
}) {
  const activityItems = props.items
  return (
    <div className='flex flex-col gap-1.5' data-testid='handoff-live-activities'>
      <div className='text-[11px] font-medium text-muted-foreground'>
        Tool calls & runtime activity ({activityItems.length})
        {props.truncated ? ' · truncated' : ''}
      </div>
      {activityItems.map((item, idx) =>
        item.type === 'agentUpdate' && item.text ? (
          <div
            key={item.id ?? `upd-${idx}`}
            className='rounded-md bg-muted/30 px-2.5 py-1.5 text-xs text-muted-foreground'
          >
            <MessageText text={item.text} featureId='' agentId={null} />
          </div>
        ) : (
          <ConversationActivity key={item.id ?? `act-${idx}`} item={item} compact />
        ),
      )}
    </div>
  )
}

export function AttemptsList(props: {
  runs: HandoffRun[]
  currentRunId: string
  onSelectRun: (runId: string, revision: number) => void
}) {
  const view = { runs: props.runs }
  return (
    <Collapsible>
      <CollapsibleTrigger className='group flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:underline'>
        <ChevronRightIcon
          aria-hidden
          className='size-3 transition-transform group-data-[state=open]:rotate-90'
        />
        All execution attempts ({view.runs.length})
      </CollapsibleTrigger>
      <CollapsibleContent className='pt-1.5'>
        <ul className='flex flex-col gap-1 text-[11px]'>
          {[...view.runs].reverse().map((item) => {
            const num = view.runs.findIndex((r) => r.id === item.id) + 1
            const st = runStatusLabels[item.status]
            const active = item.id === props.currentRunId
            return (
              <li key={item.id}>
                <button
                  type='button'
                  onClick={() => props.onSelectRun(item.id, item.revision)}
                  className={`flex w-full flex-wrap items-center gap-x-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-muted/50 ${
                    active ? 'bg-muted/40 font-medium' : ''
                  }`}
                >
                  <span>Attempt {num}</span>
                  <span className='text-muted-foreground'>Rev {item.revision}</span>
                  <StatusText label={st.label} tone={st.tone} />
                  <span className='ml-auto text-muted-foreground'>
                    {formatTime({ value: item.startedAt ?? item.createdAt }).text}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Load errors, uncertain ownership, missing evidence and partial attribution. */
export function ExecutionNotices(props: {
  error?: string | null
  execution: RunExecution | null
}) {
  const { execution } = props
  return (
    <>
      {props.error ? (
        <p role='alert' className='text-[11px] text-destructive'>
          Could not load execution output: {props.error}
        </p>
      ) : null}

      {execution?.ownershipUncertain ? (
        <p
          role='status'
          className='flex items-start gap-1.5 rounded-md bg-warning/10 p-2 text-[11px]'
        >
          <CircleAlertIcon aria-hidden className='mt-px size-3.5 shrink-0 text-warning' />
          Runtime ownership is uncertain while an earlier process exits.
        </p>
      ) : null}

      {execution?.missingEvidenceReason ? (
        <p
          role='status'
          data-testid='handoff-missing-evidence'
          className='rounded-md bg-muted/40 p-2 text-[11px] text-pretty text-muted-foreground'
        >
          {execution.missingEvidenceReason}
        </p>
      ) : null}

      {execution?.attribution === 'partial' && execution.attributionNote ? (
        <p className='rounded-md bg-warning/10 p-2 text-[11px] text-muted-foreground'>
          {execution.attributionNote}
        </p>
      ) : null}
    </>
  )
}
