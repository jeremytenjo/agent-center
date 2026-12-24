import {
  ArrowDownIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  ExternalLinkIcon,
  FolderGit2Icon,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { useHandoffRunExecution } from '../../../lib/useHandoffs/useHandoffs'
import {
  type ConversationApproval,
  type ConversationItem,
  type ConversationQuestion,
} from '../../../../conversations/lib/useConversation/useConversation'
import { openConversation } from '../../../../conversations/lib/openConversation/openConversation'
import { answerAgentRequest } from '../../../../conversations/lib/agentRequests/answerAgentRequest/answerAgentRequest'
import type { HandoffView } from '../../../../../schemas/handoffView.schema'
import {
  AgentApprovalCard,
  AnsweredQuestionLines,
} from '../../../../conversations/ui/AgentInteractionCards/AgentInteractionCards'
import { AgentQuestionCard } from '../../../../conversations/ui/AgentQuestionCard/AgentQuestionCard'
import {
  AgentPlanCard,
  type AgentPlanCardItem,
} from '../../../../conversations/ui/AgentPlanCard/AgentPlanCard'
import { MessageText } from '../../../../conversations/ui/ConversationMessage/MessageText/MessageText'
import {
  ConversationActivity,
  LiveAgentWork,
} from '../../../../conversations/ui/ConversationActivity/ConversationActivity'
import { Button } from '../../../../../components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../components/ui/collapsible'
import { Skeleton } from '../../../../../components/ui/skeleton'
import { ConversationLink } from '../ConversationLink/ConversationLink'
import { HandoffClarificationStatus } from '../HandoffClarificationStatus/HandoffClarificationStatus'
import { StatusText } from '../StatusText/StatusText'
import {
  formatDuration,
  formatTime,
  runStatusLabels,
} from '../utils/handoffLabels/handoffLabels'
import type { ExecutionSelection } from '../utils/resolveExecutionSelection/resolveExecutionSelection'

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])
  return now
}

function mapPlanItems(
  plan: { step: string; status: string }[] | null,
): AgentPlanCardItem[] {
  if (!plan) return []
  return plan.map((entry, index) => ({
    id: String(index),
    text: entry.step,
    status:
      entry.status === 'completed' || entry.status === 'in_progress'
        ? entry.status
        : 'pending',
  }))
}

/**
 * Execution inspection surface for the selected handoff attempt: supports live
 * streaming updates during active execution and truthful historical inspection
 * using attributed turns and bounded runtime snapshots. Reuses Agent Center's
 * existing activity, plan, question, approval, and Markdown components.
 */
export function HandoffLiveOutput(props: {
  view: HandoffView
  selection: ExecutionSelection
  activeTab: boolean
  onSelectRun: (runId: string, revision: number) => void
  onOpenArtifacts: () => void
}) {
  const { view, selection } = props
  const run = selection.run
  const isRunning = run?.status === 'running'
  const now = useNow(Boolean(isRunning && props.activeTab))
  const exec = useHandoffRunExecution({
    handoffId: view.handoff.id,
    runId: run?.id ?? null,
    active: Boolean(isRunning),
    enabled: props.activeTab && Boolean(run),
  })

  const [questionBusy, setQuestionBusy] = useState(false)
  const [approvalBusy, setApprovalBusy] = useState<
    'accept' | 'acceptForSession' | 'decline' | null
  >(null)
  const [interactionError, setInteractionError] = useState<string | null>(null)
  const [pinnedBottom, setPinnedBottom] = useState(true)
  const outputRef = useRef<HTMLDivElement>(null)

  const execution = exec.data?.runId === run?.id ? exec.data : null

  useEffect(() => {
    if (!execution?.live || !pinnedBottom) return
    const el = outputRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [
    execution?.activities.length,
    execution?.turns.length,
    execution?.progress,
    execution?.live,
    pinnedBottom,
  ])

  const handleScroll = () => {
    const el = outputRef.current
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48
    setPinnedBottom(nearBottom)
  }

  const handleAnswerQuestion = (payload: unknown) => {
    if (!execution?.live || !execution.question || questionBusy) return
    setQuestionBusy(true)
    setInteractionError(null)
    void answerAgentRequest({
      kind: 'question',
      conversationId: execution.destinationConversationId,
      id: execution.question.id,
      answer: payload,
    })
      .then(() => {
        void exec.refresh()
      })
      .catch((error) => {
        setInteractionError(
          error instanceof Error ? error.message : 'Could not send answer.',
        )
      })
      .finally(() => {
        setQuestionBusy(false)
      })
  }

  const handleRespondApproval = (decision: 'accept' | 'acceptForSession' | 'decline') => {
    if (!execution?.live || !execution.approval || approvalBusy) return
    setApprovalBusy(decision)
    setInteractionError(null)
    void answerAgentRequest({
      kind: 'approval',
      conversationId: execution.destinationConversationId,
      id: execution.approval.id,
      decision,
    })
      .then(() => {
        void exec.refresh()
      })
      .catch((error) => {
        setInteractionError(
          error instanceof Error ? error.message : 'Could not send decision.',
        )
      })
      .finally(() => {
        setApprovalBusy(null)
      })
  }

  if (!run) {
    return (
      <div className='flex min-w-0 flex-col gap-3' data-testid='handoff-live-output'>
        <p className='text-xs text-muted-foreground'>
          No execution attempt has started for{' '}
          {selection.revision
            ? `Revision ${selection.revision.revision}`
            : 'this handoff'}{' '}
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

  const destination = view.conversations[run.destinationConversationId]
  const runStatus = runStatusLabels[run.status]
  const planItems = mapPlanItems(execution?.plan ?? null)
  const activityItems = (execution?.activities ?? []).filter(
    (item) => item.type !== 'agentPlan',
  ) as unknown as ConversationItem[]

  return (
    <div className='flex min-w-0 flex-col gap-3' data-testid='handoff-live-output'>
      {/* Metadata summary */}
      <div className='flex flex-col gap-1.5 rounded-md border border-border/70 bg-muted/20 p-2 text-[11px]'>
        <div className='flex flex-wrap items-center gap-x-2 gap-y-1'>
          <span className='font-semibold'>
            Attempt {selection.attemptNumber ?? 1} · Rev {run.revision}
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

      {/* Loading / error / attribution notices */}
      {exec.loading && !execution ? (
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
      ) : null}

      {exec.error ? (
        <p role='alert' className='text-[11px] text-destructive'>
          Could not load execution output: {exec.error}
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

      {/* Recorded agent plan (only when exposed by provider) */}
      {planItems.length > 0 ? (
        <div data-testid='handoff-live-plan'>
          <AgentPlanCard
            title='Plan'
            items={planItems}
            working={Boolean(execution?.live)}
          />
        </div>
      ) : null}

      <HandoffClarificationStatus view={view} runId={run.id} />

      {/* Pending question or permission request (only when live on this run) */}
      {execution?.live && execution.question ? (
        <div data-testid='handoff-live-question'>
          <AgentQuestionCard
            question={execution.question as ConversationQuestion}
            busy={questionBusy}
            error={interactionError}
            onAnswer={handleAnswerQuestion}
          />
        </div>
      ) : null}

      {execution?.live && execution.approval ? (
        <div data-testid='handoff-live-approval'>
          <AgentApprovalCard
            approval={execution.approval as ConversationApproval}
            busy={approvalBusy}
            error={interactionError}
            onRespond={handleRespondApproval}
          />
        </div>
      ) : null}

      {/* Chronological execution activity & attributed turns */}
      {execution ? (
        <div className='relative flex min-w-0 flex-col gap-2'>
          <div
            ref={outputRef}
            onScroll={handleScroll}
            className='flex max-h-[28rem] min-w-0 flex-col gap-2 overflow-y-auto pr-0.5'
            data-testid='handoff-execution-stream'
          >
            {execution.turns.map((turn) => {
              if (turn.kind === 'instructions') {
                return (
                  <Collapsible key={turn.id}>
                    <CollapsibleTrigger className='group flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground hover:underline'>
                      <ChevronRightIcon
                        aria-hidden
                        className='size-3 transition-transform group-data-[state=open]:rotate-90'
                      />
                      Dispatched instructions ·{' '}
                      {formatTime({ value: turn.createdAt }).text}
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
                    {formatTime({ value: turn.createdAt }).text} · Agent Center requested
                    the structured implementation report.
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
            })}

            {activityItems.length > 0 ? (
              <div
                className='flex flex-col gap-1.5'
                data-testid='handoff-live-activities'
              >
                <div className='text-[11px] font-medium text-muted-foreground'>
                  Tool calls & runtime activity ({activityItems.length})
                  {execution.snapshotTruncated ? ' · truncated' : ''}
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
                    <ConversationActivity
                      key={item.id ?? `act-${idx}`}
                      item={item}
                      compact
                    />
                  ),
                )}
              </div>
            ) : null}

            {execution.live ? (
              <LiveAgentWork
                startedAt={execution.startedAt}
                progress={execution.progress}
              />
            ) : null}
          </div>

          {execution.live && !pinnedBottom ? (
            <Button
              type='button'
              size='sm'
              variant='secondary'
              className='self-end text-[11px]'
              onClick={() => {
                setPinnedBottom(true)
                const el = outputRef.current
                if (el) el.scrollTop = el.scrollHeight
              }}
            >
              <ArrowDownIcon data-icon='inline-start' aria-hidden />
              Jump to latest
            </Button>
          ) : null}
        </div>
      ) : null}

      {execution?.runtimeError || run.failure ? (
        <p
          role='alert'
          className='rounded-md border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-pretty text-destructive [overflow-wrap:anywhere]'
        >
          {execution?.runtimeError ?? run.failure}
        </p>
      ) : null}

      {/* Compact attempts & assignments list */}
      {view.runs.length > 1 ? (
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
                const active = item.id === run.id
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
      ) : null}
    </div>
  )
}
