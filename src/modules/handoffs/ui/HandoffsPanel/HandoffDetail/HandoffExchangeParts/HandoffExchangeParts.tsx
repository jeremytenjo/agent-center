import { ChevronRightIcon, FolderGit2Icon, TerminalIcon } from 'lucide-react'

import type { HandoffsPanelTab } from '../../../../lib/handoffsPanel/handoffsPanel'
import type {
  HandoffEvent,
  HandoffRevision,
} from '../../../../../../schemas/handoff.schema'
import type { HandoffView } from '../../../../../../schemas/handoffView.schema'
import { cn } from 'cn'
import { MessageText } from '../../../../../conversations/ui/ConversationMessage/MessageText/MessageText'
import { Button } from '../../../../../../components/ui/button'
import { ErrorMessage } from '../../../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../../components/ui/collapsible'
import { ConversationLink } from '../../ConversationLink/ConversationLink'
import { HandoffClarificationList } from '../../HandoffClarificationList/HandoffClarificationList'
import { HandoffReviewDetails } from '../../HandoffReviewDetails/HandoffReviewDetails'
import { HandoffReportView } from '../../HandoffReportView/HandoffReportView'
import { StatusText } from '../../StatusText/StatusText'
import {
  describeActor,
  formatTime,
  runStatusLabels,
} from '../../utils/handoffLabels/handoffLabels'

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

/** The Manager's instructions for one revision, collapsible. */
export function RevisionInstructions(props: {
  revision: HandoffRevision
  defaultOpen: boolean
}) {
  const { revision } = props
  return (
    <Collapsible defaultOpen={props.defaultOpen}>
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
            <MessageText text={revision.instructions} featureId='' agentId={null} />
          </div>
          <Lists revision={revision} />
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * One execution attempt: its status, where its instructions and outcome were
 * delivered, report recovery, failures, clarifications and its report.
 */
export function ExchangeAttempt(props: {
  view: HandoffView
  run: HandoffView['runs'][number]
  selected: boolean
  onInspectAttempt?: (args: {
    runId: string
    revision: number
    tab: HandoffsPanelTab
  }) => void
}) {
  const { view, run } = props
  const attempt = view.runs.findIndex((item) => item.id === run.id) + 1
  const status = runStatusLabels[run.status]
  const report = view.reports.find((item) => item.runId === run.id)
  const runSelected = props.selected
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
          {formatTime({ value: run.reportRequestedAt }).text} · Agent Center requested a
          structured report after the turn ended without one.
        </p>
      ) : null}
      {run.failure ? <ErrorMessage size='sm' message={run.failure} /> : null}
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
}

/** The Manager accepting the implementation or requesting changes. */
export function ManagerReviewEvent(props: { view: HandoffView; event: HandoffEvent }) {
  const { view, event } = props
  const feedback =
    typeof event.details.feedback === 'string' ? event.details.feedback : null
  const review = view.reviews.find((item) => item.id === event.details.reviewId)
  return (
    <div
      data-testid='handoff-review'
      className={cn(
        'flex flex-col gap-0.5 rounded-md p-2 text-[11px]',
        event.type === 'implementation_accepted' ? 'bg-success/10' : 'bg-review/10',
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
}
