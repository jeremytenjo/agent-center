import { ArrowDownIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useHandoffRunExecution } from '../../../lib/useHandoffs/useHandoffs'
import {
  type ConversationApproval,
  type ConversationItem,
  type ConversationQuestion,
} from '../../../../conversations/lib/useConversation/useConversation'
import type { HandoffView } from '../../../../../schemas/handoffView.schema'
import { AgentApprovalCard } from '../../../../conversations/ui/AgentInteractionCards/AgentInteractionCards'
import { AgentQuestionCard } from '../../../../conversations/ui/AgentQuestionCard/AgentQuestionCard'
import {
  AgentPlanCard,
  type AgentPlanCardItem,
} from '../../../../conversations/ui/AgentPlanCard/AgentPlanCard'
import { LiveAgentWork } from '../../../../conversations/ui/ConversationActivity/ConversationActivity'
import { Button } from '../../../../../components/ui/button'
import { HandoffClarificationStatus } from '../HandoffClarificationStatus/HandoffClarificationStatus'
import type { ExecutionSelection } from '../utils/resolveExecutionSelection/resolveExecutionSelection'
import { useLiveOutputInteractions } from './useLiveOutputInteractions/useLiveOutputInteractions'
import {
  AttemptsList,
  ExecutionActivities,
  ExecutionNotices,
  ExecutionTurn,
  LiveOutputSkeleton,
  NoRunYet,
  RunSummary,
} from './HandoffLiveOutputParts/HandoffLiveOutputParts'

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
  const {
    execution,
    questionBusy,
    approvalBusy,
    interactionError,
    pinnedBottom,
    outputRef,
    handleScroll,
    handleAnswerQuestion,
    handleRespondApproval,
    jumpToLatest,
  } = useLiveOutputInteractions({ exec, runId: run?.id })

  if (!run) return <NoRunYet selection={selection} />

  const planItems = mapPlanItems(execution?.plan ?? null)
  const activityItems = (execution?.activities ?? []).filter(
    (item) => item.type !== 'agentPlan',
  ) as unknown as ConversationItem[]

  return (
    <div className='flex min-w-0 flex-col gap-3' data-testid='handoff-live-output'>
      {/* Metadata summary */}
      <RunSummary
        view={view}
        run={run}
        attemptNumber={selection.attemptNumber ?? 1}
        execution={execution}
        now={now}
        onOpenArtifacts={props.onOpenArtifacts}
      />

      {/* Loading / error / attribution notices */}
      {exec.loading && !execution ? <LiveOutputSkeleton /> : null}

      <ExecutionNotices error={exec.error} execution={execution} />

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
            {execution.turns.map((turn) => (
              <ExecutionTurn key={turn.id} turn={turn} />
            ))}

            {activityItems.length > 0 ? (
              <ExecutionActivities
                items={activityItems}
                truncated={Boolean(execution.snapshotTruncated)}
              />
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
              onClick={jumpToLatest}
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
        <AttemptsList
          runs={view.runs}
          currentRunId={run.id}
          onSelectRun={props.onSelectRun}
        />
      ) : null}
    </div>
  )
}
