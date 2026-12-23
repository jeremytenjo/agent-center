import { ChevronRightIcon, CircleAlertIcon, WorkflowIcon } from 'lucide-react'
import { useState } from 'react'

import type {
  HandoffConversationRef,
  HandoffOverviewItem,
  InitiativeOverviewItem,
} from '../../../../../schemas/handoffView.schema'
import { cn } from 'cn'
import { InitiativeControls } from '../../InitiativeControls/InitiativeControls'
import { Button } from '../../../../../components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../components/ui/collapsible'
import { ConversationLink } from '../ConversationLink/ConversationLink'
import { StatusText } from '../StatusText/StatusText'
import type { ManagerGroup } from '../utils/groupByManager/groupByManager'
import {
  formatTime,
  handoffStatusLabels,
  initiativeStatusLabels,
} from '../utils/handoffLabels/handoffLabels'

function HandoffRow(props: {
  item: HandoffOverviewItem
  conversations: Record<string, HandoffConversationRef>
  onSelect: (handoffId: string) => void
}) {
  const { handoff, attention, waiting, latestRun } = props.item
  const status = handoffStatusLabels[handoff.status]
  const implementationId =
    handoff.destinationConversationId ?? latestRun?.destinationConversationId ?? null
  const implementation = implementationId ? props.conversations[implementationId] : null
  return (
    <button
      type='button'
      data-testid='handoff-row'
      data-handoff-id={handoff.id}
      onClick={() => props.onSelect(handoff.id)}
      className='flex w-full min-w-0 flex-col gap-0.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none'
    >
      <span className='flex min-w-0 items-center gap-2'>
        <span
          className='min-w-0 flex-1 truncate text-xs font-medium'
          title={handoff.title}
        >
          {handoff.title}
        </span>
        {handoff.currentRevision > 1 ? (
          <span className='shrink-0 text-[11px] text-muted-foreground tabular-nums'>
            Rev {handoff.currentRevision}
          </span>
        ) : null}
      </span>
      <span className='flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground'>
        <StatusText label={status.label} tone={status.tone} className='shrink-0' />
        {/* A new conversation is named after its handoff; repeat the name only when it differs. */}
        {implementation &&
        (!implementation.exists || implementation.title !== handoff.title) ? (
          <>
            <span aria-hidden>·</span>
            <span className='truncate' title={implementation.title}>
              {implementation.exists ? implementation.title : 'Deleted conversation'}
            </span>
          </>
        ) : null}
        <span className='ml-auto shrink-0 pl-2 tabular-nums'>
          {formatTime({ value: handoff.updatedAt }).text}
        </span>
      </span>
      {attention ? (
        <span className='flex min-w-0 items-start gap-1 text-[11px] text-warning'>
          <CircleAlertIcon aria-hidden className='mt-px size-3 shrink-0' />
          <span className='line-clamp-2 text-pretty'>{attention.reason}</span>
        </span>
      ) : waiting ? (
        <span
          className='truncate text-[11px] text-muted-foreground'
          title={waiting.reason}
        >
          {waiting.reason}
        </span>
      ) : null}
    </button>
  )
}

function InitiativeGroup(props: {
  item: InitiativeOverviewItem
  conversations: Record<string, HandoffConversationRef>
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect: (handoffId: string) => void
}) {
  const { initiative, attention, progress, handoffs } = props.item
  const status = initiativeStatusLabels[initiative.status]
  const [controlsOpen, setControlsOpen] = useState(false)
  // A decision the person owes is shown right away; other controls on request.
  const showControls = Boolean(attention) || controlsOpen
  return (
    <Collapsible open={props.open} onOpenChange={props.onOpenChange}>
      <div data-testid='handoff-initiative' className='flex min-w-0 flex-col'>
        <div className='flex min-w-0 items-center gap-1 pr-1'>
          <CollapsibleTrigger asChild>
            <button
              type='button'
              className='flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-1 text-left hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none'
            >
              <ChevronRightIcon
                aria-hidden
                className={cn(
                  'size-3 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
                  props.open && 'rotate-90',
                )}
              />
              <span
                className='min-w-0 flex-1 truncate text-xs font-medium'
                title={initiative.title}
              >
                {initiative.title}
              </span>
              {/* The name comes from the visible text, read as "title, status". */}
              <span className='sr-only'>, </span>
              <StatusText
                label={status.label}
                tone={status.tone}
                className='shrink-0 text-[11px] text-muted-foreground'
              />
            </button>
          </CollapsibleTrigger>
        </div>
        <div className='flex min-w-0 flex-wrap items-center gap-x-2 pl-5 text-[11px] text-muted-foreground'>
          <span title='Accepted handoffs out of the handoffs defined so far, not the whole initiative scope.'>
            {progress.total
              ? `${progress.accepted} of ${progress.total} handoff${progress.total === 1 ? '' : 's'} accepted`
              : 'No handoffs yet'}
          </span>
          {attention ? null : (
            <Button
              type='button'
              variant='link'
              size='sm'
              className='h-auto p-0 text-[11px]'
              aria-expanded={controlsOpen}
              onClick={() => setControlsOpen((value) => !value)}
            >
              {controlsOpen ? 'Hide initiative' : 'View initiative'}
            </Button>
          )}
        </div>
        {attention ? (
          <p className='flex items-start gap-1 pl-5 text-[11px] text-pretty text-warning'>
            <CircleAlertIcon aria-hidden className='mt-px size-3 shrink-0' />
            {attention.reason}
          </p>
        ) : null}
        {showControls ? (
          <div className='py-1.5 pl-5'>
            <InitiativeControls initiativeId={initiative.id} showClosed />
          </div>
        ) : null}
        <CollapsibleContent>
          <div className='flex min-w-0 flex-col pl-3'>
            {handoffs.length ? (
              handoffs.map((entry) => (
                <HandoffRow
                  key={entry.handoff.id}
                  item={entry}
                  conversations={props.conversations}
                  onSelect={props.onSelect}
                />
              ))
            ) : progress.total ? (
              <p className='px-2 py-1 text-[11px] text-muted-foreground'>
                No handoffs match this filter.
              </p>
            ) : null}
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}

/**
 * Manager → initiative → handoff. The grouping shows who started the work;
 * implementation conversations stay ordinary conversations in the agents rail.
 */
export function HandoffsList(props: {
  groups: ManagerGroup[]
  conversations: Record<string, HandoffConversationRef>
  collapsedManagers: string[]
  collapsedInitiatives: string[]
  onToggleManager: (id: string, open: boolean) => void
  onToggleInitiative: (id: string, open: boolean) => void
  onSelect: (handoffId: string) => void
  /** One Manager in scope: its header adds nothing. */
  hideManagerHeader?: boolean
}) {
  return (
    <div className='flex min-w-0 flex-col gap-1'>
      {props.groups.map((group) => {
        const open = !props.collapsedManagers.includes(group.managerConversationId)
        const manager = group.manager
        const initiatives = group.initiatives.map((item) => (
          <InitiativeGroup
            key={item.initiative.id}
            item={item}
            conversations={props.conversations}
            open={!props.collapsedInitiatives.includes(item.initiative.id)}
            onOpenChange={(next) => props.onToggleInitiative(item.initiative.id, next)}
            onSelect={props.onSelect}
          />
        ))
        if (props.hideManagerHeader)
          return (
            <div key={group.managerConversationId} className='flex flex-col gap-1'>
              {initiatives}
            </div>
          )
        return (
          <Collapsible
            key={group.managerConversationId}
            open={open}
            onOpenChange={(next) =>
              props.onToggleManager(group.managerConversationId, next)
            }
          >
            <section
              data-testid='handoff-manager-group'
              aria-label={`Manager ${manager?.title ?? 'conversation'}`}
              className='flex min-w-0 flex-col border-b border-border/60 pb-1 last:border-b-0'
            >
              <div className='flex min-w-0 items-center gap-1.5 py-1'>
                <CollapsibleTrigger asChild>
                  <button
                    type='button'
                    className='flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 py-1 text-left hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none'
                  >
                    <ChevronRightIcon
                      aria-hidden
                      className={cn(
                        'size-3 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
                        open && 'rotate-90',
                      )}
                    />
                    <WorkflowIcon
                      aria-hidden
                      className='size-3.5 shrink-0 text-muted-foreground'
                    />
                    <span
                      className='min-w-0 flex-1 truncate text-xs font-semibold'
                      title={manager?.title}
                    >
                      {manager?.exists === false
                        ? 'Deleted Manager conversation'
                        : (manager?.title ?? 'Manager')}
                      {manager?.archived ? (
                        <span className='font-normal text-muted-foreground'>
                          {' '}
                          (archived)
                        </span>
                      ) : null}
                    </span>
                    {group.activeCount ? (
                      <span
                        className='shrink-0 text-[11px] text-muted-foreground tabular-nums'
                        title={`${group.activeCount} active or queued`}
                      >
                        {group.activeCount} active
                      </span>
                    ) : null}
                    {group.attentionCount ? (
                      <CircleAlertIcon
                        aria-label={`${group.attentionCount} need attention`}
                        className='size-3.5 shrink-0 text-warning'
                      />
                    ) : null}
                  </button>
                </CollapsibleTrigger>
                {manager?.exists ? (
                  <ConversationLink
                    conversation={manager}
                    label='Open'
                    className='shrink-0'
                  />
                ) : null}
              </div>
              <CollapsibleContent>
                <div className='flex min-w-0 flex-col gap-1 pl-2'>{initiatives}</div>
              </CollapsibleContent>
            </section>
          </Collapsible>
        )
      })}
    </div>
  )
}
