import { ChevronRightIcon, FolderGit2Icon, TerminalIcon } from 'lucide-react'

import type { HandoffsPanelTab } from '../../../lib/handoffsPanel/handoffsPanel'
import type { HandoffEvent, HandoffRevision } from '@agent-center/schemas/handoff.schema'
import type { HandoffView } from '@agent-center/schemas/handoffView.schema'
import { cn } from 'cn'
import { MessageText } from '@agent-center/modules/conversations/ui/ConversationMessage/ConversationMessage'
import { Button } from '@agent-center/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@agent-center/components/ui/collapsible'
import { ConversationLink } from '../ConversationLink/ConversationLink'
import { HandoffClarificationList } from '../HandoffClarificationList/HandoffClarificationList'
import { HandoffReviewDetails } from '../HandoffReviewDetails/HandoffReviewDetails'
import { HandoffReportView } from '../HandoffReportView/HandoffReportView'
import { StatusText } from '../StatusText/StatusText'
import {
  describeActor,
  formatTime,
  runStatusLabels,
} from '../utils/handoffLabels/handoffLabels'

function Lists(props: { revision: HandoffRevision }) {
  const sections = [
    ['Requirements', props.revision.requirements],
    ['Constraints', props.revision.constraints],
    ['Acceptance criteria', props.revision.acceptanceCriteria],
    ['Verification', props.revision.verification],
  ] as const
  return (
    <>
      {sections
        .filter(([, items]) => items.length)
        .map(([title, items]) => (
          <div key={title} className='flex flex-col gap-0.5'>
            <div className='text-[11px] font-medium'>{title}</div>
            <ul className='flex list-disc flex-col gap-0.5 pl-4 text-[11px] text-muted-foreground'>
              {items.map((item, index) => (
                <li key={index} className='text-pretty [overflow-wrap:anywhere]'>
                  {item}
                </li>
              ))}
            </ul>
          </div>
        ))}
    </>
  )
}

const deliveryLabel: Record<string, string> = {
  pending: 'not delivered yet',
  delivered: 'delivered',
  failed: 'delivery failed',
  cancelled: 'delivery cancelled',
}

/**
 * The complete handoff-specific communication timeline between the Manager and
 * the implementation agent, organized by revision: immutable instructions,
 * delivery provenance, report-recovery notices, clarifications, structured
 * reports, failures, and Manager reviews.
 */
export function HandoffExchange(props: {
  view: HandoffView
  events: HandoffEvent[]
  selectedRevision?: number | null
  selectedRunId?: string | null
  onInspectAttempt?: (args: {
    runId: string
    revision: number
    tab: HandoffsPanelTab
  }) => void
}) {
  const { view } = props
  const revisions = [...view.revisions].reverse()
  return (
    <div className='flex min-w-0 flex-col gap-3' data-testid='handoff-exchange'>
      {revisions.length === 0 ? (
        <p className='text-xs text-muted-foreground'>
          The Manager has not written instructions for this handoff yet.
        </p>
      ) : null}
      {revisions.map((revision) => {
        const current = revision.revision === view.handoff.currentRevision
        const selected = props.selectedRevision === revision.revision
        const runs = view.runs.filter((run) => run.revision === revision.revision)
        const reviews = props.events.filter(
          (event) =>
            event.revision === revision.revision &&
            (event.type === 'changes_requested' ||
              event.type === 'implementation_accepted'),
        )
        // Questions the user answered in the implementation conversation; routed ones show per attempt.
        const clarifications = props.events.filter(
          (event) =>
            event.revision === revision.revision &&
            !event.details.clarificationId &&
            (event.type === 'clarification_requested' ||
              event.type === 'clarification_resolved'),
        )
        const author = describeActor({
          actor: revision.createdBy,
          conversations: view.conversations,
        }).label

        return (
          <section
            key={revision.revision}
            data-testid='handoff-revision'
            data-selected={selected ? 'true' : undefined}
            className={cn(
              'flex min-w-0 flex-col gap-2 border-b border-border/60 pb-3 last:border-b-0',
              selected && 'rounded-md bg-muted/20 p-2',
            )}
          >
            <div className='flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs'>
              <span className='font-semibold'>Revision {revision.revision}</span>
              {current ? <span className='text-[11px] text-info'>Current</span> : null}
              <span className='text-[11px] text-muted-foreground'>
                Scope v{revision.scopeVersion} · From {author} ·{' '}
                {formatTime({ value: revision.createdAt }).text}
              </span>
            </div>
            {revision.reason ? (
              <p className='text-[11px] text-pretty text-muted-foreground'>
                Revision reason: {revision.reason}
              </p>
            ) : null}
            <Collapsible defaultOpen={selected || current}>
              <CollapsibleTrigger className='group flex items-center gap-1 text-[11px] font-medium hover:underline'>
                <ChevronRightIcon
                  aria-hidden
                  className='size-3 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none'
                />
                {revision.revision > 1
                  ? 'Revised instructions from the Manager'
                  : 'Instructions from the Manager'}
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className='mt-1 flex flex-col gap-2 rounded-md bg-muted/40 p-2'>
                  <div className='text-[11px] text-muted-foreground'>
                    Objective: {revision.objective}
                  </div>
                  <div className='text-xs'>
                    <MessageText
                      text={revision.instructions}
                      featureId=''
                      agentId={null}
                    />
                  </div>
                  <Lists revision={revision} />
                </div>
              </CollapsibleContent>
            </Collapsible>

            {runs.length === 0 ? (
              <p className='text-[11px] text-muted-foreground'>
                No execution attempts have started for Revision {revision.revision} yet.
              </p>
            ) : null}

            {runs.map((run) => {
              const attempt = view.runs.findIndex((item) => item.id === run.id) + 1
              const status = runStatusLabels[run.status]
              const report = view.reports.find((item) => item.runId === run.id)
              const runSelected = props.selectedRunId === run.id
              const instructions = view.deliveries.find(
                (delivery) =>
                  delivery.runId === run.id &&
                  (delivery.purpose === 'implementation_instructions' ||
                    delivery.purpose === 'revision_instructions'),
              )
              const outcome = view.deliveries.find(
                (delivery) =>
                  delivery.runId === run.id &&
                  (delivery.purpose === 'implementation_report' ||
                    delivery.purpose === 'failure_notification'),
              )
              return (
                <div
                  key={run.id}
                  data-testid='handoff-exchange-attempt'
                  data-selected={runSelected ? 'true' : undefined}
                  className={cn(
                    'flex min-w-0 flex-col gap-1.5 border-l-2 pl-2',
                    runSelected ? 'border-info' : 'border-border',
                  )}
                >
                  <div className='flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]'>
                    <span className='font-medium'>Attempt {attempt}</span>
                    <StatusText label={status.label} tone={status.tone} />
                    <ConversationLink
                      conversation={view.conversations[run.destinationConversationId]}
                    />
                    <span className='text-muted-foreground'>
                      {formatTime({ value: run.startedAt ?? run.createdAt }).text}
                    </span>
                    {props.onInspectAttempt ? (
                      <span className='ml-auto flex items-center gap-1'>
                        <Button
                          type='button'
                          variant='ghost'
                          size='sm'
                          className='h-5 px-1.5 text-[10px]'
                          onClick={() =>
                            props.onInspectAttempt?.({
                              runId: run.id,
                              revision: run.revision,
                              tab: 'live',
                            })
                          }
                        >
                          <TerminalIcon data-icon='inline-start' aria-hidden />
                          Output
                        </Button>
                        <Button
                          type='button'
                          variant='ghost'
                          size='sm'
                          className='h-5 px-1.5 text-[10px]'
                          onClick={() =>
                            props.onInspectAttempt?.({
                              runId: run.id,
                              revision: run.revision,
                              tab: 'artifacts',
                            })
                          }
                        >
                          <FolderGit2Icon data-icon='inline-start' aria-hidden />
                          Artifacts
                        </Button>
                      </span>
                    ) : null}
                  </div>
                  <div className='text-[11px] text-muted-foreground'>
                    Instructions{' '}
                    {instructions
                      ? `${deliveryLabel[instructions.status] ?? instructions.status}${
                          instructions.attemptCount > 1
                            ? ` after ${instructions.attemptCount} delivery tries`
                            : ''
                        }`
                      : 'not recorded'}
                    {outcome
                      ? ` · Outcome to the Manager ${deliveryLabel[outcome.status] ?? outcome.status}`
                      : ''}
                  </div>
                  {run.reportRequestedAt ? (
                    <p className='text-[11px] text-muted-foreground'>
                      {formatTime({ value: run.reportRequestedAt }).text} · Agent Center
                      requested a structured report after the turn ended without one.
                    </p>
                  ) : null}
                  {run.failure ? (
                    <p className='text-[11px] text-pretty text-destructive [overflow-wrap:anywhere]'>
                      {run.failure}
                    </p>
                  ) : null}
                  <HandoffClarificationList
                    clarifications={view.clarifications.filter(
                      (clarification) => clarification.runId === run.id,
                    )}
                    conversations={view.conversations}
                  />
                  {report ? (
                    <HandoffReportView report={report} />
                  ) : ['completed', 'failed', 'interrupted'].includes(run.status) ? (
                    <p className='text-[11px] text-muted-foreground'>
                      No implementation report was submitted for this attempt.
                    </p>
                  ) : null}
                </div>
              )
            })}
            {clarifications.map((event) => (
              <p
                key={event.id}
                className={cn(
                  'text-[11px]',
                  event.type === 'clarification_requested'
                    ? 'text-warning'
                    : 'text-muted-foreground',
                )}
              >
                {formatTime({ value: event.occurredAt }).text} ·{' '}
                {event.type === 'clarification_requested'
                  ? 'The implementation agent asked a question or needed a permission in its conversation.'
                  : 'The clarification or permission request was resolved.'}
              </p>
            ))}
            {reviews.map((event) => {
              const feedback =
                typeof event.details.feedback === 'string' ? event.details.feedback : null
              const review = view.reviews.find(
                (item) => item.id === event.details.reviewId,
              )
              return (
                <div
                  key={event.id}
                  data-testid='handoff-review'
                  className={cn(
                    'flex flex-col gap-0.5 rounded-md p-2 text-[11px]',
                    event.type === 'implementation_accepted'
                      ? 'bg-success/10'
                      : 'bg-review/10',
                  )}
                >
                  <span className='font-medium'>
                    {event.type === 'implementation_accepted'
                      ? 'Manager accepted the implementation'
                      : 'Manager requested changes'}
                    <span className='font-normal text-muted-foreground'>
                      {' '}
                      ·{' '}
                      {
                        describeActor({
                          actor: event.actor,
                          conversations: view.conversations,
                        }).label
                      }{' '}
                      · {formatTime({ value: event.occurredAt }).text}
                    </span>
                  </span>
                  {feedback ? <span className='text-pretty'>{feedback}</span> : null}
                  {review ? <HandoffReviewDetails review={review} /> : null}
                </div>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}
