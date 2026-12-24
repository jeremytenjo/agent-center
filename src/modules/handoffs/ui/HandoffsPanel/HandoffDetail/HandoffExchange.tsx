import type { HandoffsPanelTab } from '../../../lib/handoffsPanel/handoffsPanel'
import type { HandoffEvent } from '../../../../../schemas/handoff.schema'
import type { HandoffView } from '../../../../../schemas/handoffView.schema'
import { cn } from 'cn'
import {
  ExchangeAttempt,
  ManagerReviewEvent,
  RevisionInstructions,
} from './HandoffExchangeParts/HandoffExchangeParts'
import { describeActor, formatTime } from '../utils/handoffLabels/handoffLabels'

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
            <RevisionInstructions revision={revision} defaultOpen={selected || current} />

            {runs.length === 0 ? (
              <p className='text-[11px] text-muted-foreground'>
                No execution attempts have started for Revision {revision.revision} yet.
              </p>
            ) : null}

            {runs.map((run) => (
              <ExchangeAttempt
                key={run.id}
                view={view}
                run={run}
                selected={props.selectedRunId === run.id}
                onInspectAttempt={props.onInspectAttempt}
              />
            ))}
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
            {reviews.map((event) => (
              <ManagerReviewEvent key={event.id} view={view} event={event} />
            ))}
          </section>
        )
      })}
    </div>
  )
}
