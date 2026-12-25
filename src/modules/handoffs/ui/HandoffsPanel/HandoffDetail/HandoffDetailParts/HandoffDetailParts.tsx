import {
  ArrowLeftIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  RotateCcwIcon,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type {
  useHandoffHistory,
  useHandoffView,
} from '../../../../lib/useHandoffs/useHandoffs'
import { InitiativeControls } from '../../../InitiativeControls/InitiativeControls'
import { Button } from '../../../../../../components/ui/button'
import { ErrorMessage } from '../../../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../../components/ui/collapsible'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../../../components/ui/select'
import { Skeleton } from '../../../../../../components/ui/skeleton'
import { ConversationLink } from '../../ConversationLink/ConversationLink'
import {
  formatTime,
  initiativeStatusLabels,
  runStatusLabels,
} from '../../utils/handoffLabels/handoffLabels'
import type { resolveExecutionSelection } from '../../utils/resolveExecutionSelection/resolveExecutionSelection'
import { HandoffTimeline } from '../HandoffTimeline'

type HandoffView = NonNullable<ReturnType<typeof useHandoffView>['data']>
type Selection = ReturnType<typeof resolveExecutionSelection>['selection']
type Conversation = HandoffView['conversations'][string]

export function BackToHandoffs(props: { onBack: () => void }) {
  return (
    <Button
      type='button'
      variant='ghost'
      size='sm'
      className='-ml-2 w-fit'
      onClick={props.onBack}
    >
      <ArrowLeftIcon data-icon='inline-start' aria-hidden />
      All handoffs
    </Button>
  )
}

export function HandoffDetailSkeleton(props: { back: ReactNode }) {
  const { back } = props
  return (
    <div
      className='flex min-w-0 flex-col gap-3 p-3'
      role='status'
      aria-label='Loading handoff'
    >
      <div className='flex min-w-0 flex-col gap-1.5'>
        {back}
        <Skeleton aria-hidden='true' className='h-5 w-2/3' />
        <Skeleton aria-hidden='true' className='h-3.5 w-36' />
        <div aria-hidden='true' className='flex flex-col gap-1.5 pt-0.5'>
          {[0, 1, 2].map((item) => (
            <div key={item} className='flex items-center gap-2'>
              <Skeleton className='h-3 w-24 shrink-0' />
              <Skeleton className='h-3 w-36' />
            </div>
          ))}
        </div>
        <div
          aria-hidden='true'
          className='mt-1 flex items-center gap-1.5 rounded-md border border-border/70 bg-muted/20 p-2'
        >
          <Skeleton className='h-7 min-w-0 flex-1 rounded-md' />
          <Skeleton className='h-7 min-w-0 flex-1 rounded-md' />
        </div>
      </div>
      <div aria-hidden='true' className='flex flex-col gap-2.5'>
        <Skeleton className='h-8 w-56 rounded-md' />
        <Skeleton className='h-24 w-full rounded-md' />
      </div>
    </div>
  )
}

/** The Manager, the implementation conversation and the initiative with its controls. */
export function HandoffPeople(props: {
  view: HandoffView
  manager: Conversation | undefined
  implementationId: string | undefined
}) {
  const { view, manager, implementationId } = props
  const [initiativeOpen, setInitiativeOpen] = useState(false)
  const initiativeStatus = initiativeStatusLabels[view.initiative.status]
  return (
    <div className='flex min-w-0 flex-col gap-0.5 text-[11px]'>
      <div className='flex min-w-0 items-center gap-2'>
        <span className='w-24 shrink-0 text-muted-foreground'>Manager</span>
        <ConversationLink conversation={manager} />
      </div>
      <div className='flex min-w-0 items-center gap-2'>
        <span className='w-24 shrink-0 text-muted-foreground'>Implementation</span>
        <ConversationLink
          conversation={implementationId ? view.conversations[implementationId] : null}
        />
      </div>
      <Collapsible open={initiativeOpen} onOpenChange={setInitiativeOpen}>
        <div className='flex min-w-0 items-center gap-2'>
          <span className='w-24 shrink-0 text-muted-foreground'>Initiative</span>
          <CollapsibleTrigger className='group flex min-w-0 items-center gap-1 hover:underline'>
            <span className='truncate' title={view.initiative.title}>
              {view.initiative.title}
            </span>
            <span className='shrink-0 text-muted-foreground'>
              · {initiativeStatus.label}
            </span>
            <ChevronRightIcon
              aria-hidden
              className='size-3 shrink-0 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none'
            />
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <div className='pt-1.5'>
            <InitiativeControls initiativeId={view.initiative.id} showClosed />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}

/** Revision and execution-attempt selectors, shared by the three tabs. */
export function ExecutionSelectors(props: {
  view: HandoffView
  selection: Selection
  onSelectRevision: (revision: number) => void
  onSelectRun: (runId: string, revision: number) => void
  onResetSelection: () => void
}) {
  const { view, selection } = props
  return (
    <div
      className='flex flex-col gap-1.5 rounded-md border border-border/70 bg-muted/20 p-2'
      data-testid='handoff-execution-selectors'
    >
      <div className='flex flex-wrap items-center gap-1.5'>
        <Select
          value={String(selection.revision?.revision ?? view.handoff.currentRevision)}
          onValueChange={(value) => props.onSelectRevision(Number(value))}
        >
          <SelectTrigger
            size='sm'
            className='h-7 min-w-0 flex-1 text-xs'
            aria-label='Select revision'
            data-testid='handoff-revision-select'
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[...view.revisions].reverse().map((rev) => (
              <SelectItem
                key={rev.revision}
                value={String(rev.revision)}
                className='text-xs'
              >
                Rev {rev.revision}
                {rev.revision === view.handoff.currentRevision ? ' (Current)' : ''} ·
                Scope v{rev.scopeVersion} · {formatTime({ value: rev.createdAt }).text}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {selection.revisionRuns.length > 0 ? (
          <Select
            value={selection.run?.id ?? ''}
            onValueChange={(runId) => {
              const matched = view.runs.find((item) => item.id === runId)
              if (matched) props.onSelectRun(matched.id, matched.revision)
            }}
          >
            <SelectTrigger
              size='sm'
              className='h-7 min-w-0 flex-1 text-xs'
              aria-label='Select execution attempt'
              data-testid='handoff-attempt-select'
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[...selection.revisionRuns].reverse().map((run) => {
                const num = view.runs.findIndex((item) => item.id === run.id) + 1
                const hasReport = view.reports.some((r) => r.runId === run.id)
                const convTitle =
                  view.conversations[run.destinationConversationId]?.title ??
                  'Implementation'
                return (
                  <SelectItem key={run.id} value={run.id} className='text-xs'>
                    Attempt {num} · {runStatusLabels[run.status].label} · {convTitle}
                    {hasReport ? ' · Report' : ''}
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>
        ) : (
          <span className='text-[11px] text-muted-foreground'>
            No execution attempts yet
          </span>
        )}
      </div>
      {selection.isViewingHistorical ? (
        <div className='flex items-center justify-between gap-2 text-[11px] text-muted-foreground'>
          <span>Inspecting historical execution</span>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            className='h-6 px-1.5 text-[11px]'
            onClick={props.onResetSelection}
          >
            <RotateCcwIcon data-icon='inline-start' aria-hidden />
            Return to current
          </Button>
        </div>
      ) : null}
    </div>
  )
}

/** Why the handoff needs the person, with a link to where each action is taken, or why it waits. */
export function HandoffAttention(props: {
  view: HandoffView
  manager: Conversation | undefined
  implementationId: string | undefined
}) {
  const { view, manager, implementationId } = props
  if (view.attention)
    return (
      <div role='status' className='min-w-0'>
        <ul aria-label='Needs your attention' className='flex min-w-0 flex-col gap-1'>
          {(view.attentions.length ? view.attentions : [view.attention]).map(
            (attention) => {
              // Each action opens where it is taken: the approval card lives
              // in the implementation conversation, a decision in the Manager's.
              const target =
                attention.kind === 'permission' || attention.kind === 'clarification'
                  ? implementationId
                    ? view.conversations[implementationId]
                    : null
                  : attention.kind === 'decision'
                    ? manager
                    : null
              return (
                <li
                  key={attention.kind}
                  className='flex items-start gap-1.5 rounded-md bg-warning/10 p-2 text-[11px] text-pretty'
                >
                  <CircleAlertIcon
                    aria-hidden
                    className='mt-px size-3.5 shrink-0 text-warning'
                  />
                  <span className='flex min-w-0 flex-col gap-0.5'>
                    <span>{attention.reason}</span>
                    {target ? (
                      <ConversationLink
                        conversation={target}
                        className='self-start'
                        label={
                          attention.kind === 'decision'
                            ? 'Open the Manager conversation'
                            : 'Open the implementation conversation'
                        }
                      />
                    ) : null}
                  </span>
                </li>
              )
            },
          )}
        </ul>
      </div>
    )
  if (view.waiting)
    return (
      <p className='rounded-md bg-muted/50 p-2 text-[11px] text-pretty text-muted-foreground'>
        {view.waiting.reason}
      </p>
    )
  return null
}

export function LifecycleHistory(props: {
  history: ReturnType<typeof useHandoffHistory>
  conversations: HandoffView['conversations']
}) {
  const { history } = props
  return (
    <Collapsible>
      <CollapsibleTrigger className='group flex items-center gap-1 text-xs font-semibold hover:underline'>
        <ChevronRightIcon
          aria-hidden
          className='size-3 transition-transform group-data-[state=open]:rotate-90 motion-reduce:transition-none'
        />
        Lifecycle history
      </CollapsibleTrigger>
      <CollapsibleContent className='pt-2'>
        {history.error && !history.data ? (
          <ErrorMessage
            size='sm'
            message={`Could not load the history: ${history.error}`}
          />
        ) : (
          <HandoffTimeline
            events={history.data?.events ?? []}
            conversations={props.conversations}
          />
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}
