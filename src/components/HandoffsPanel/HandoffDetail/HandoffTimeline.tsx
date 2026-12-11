import type { HandoffEvent } from '../../../schemas/handoff.schema'
import type { HandoffConversationRef } from '../../../schemas/handoffView.schema'
import { cn } from '../../../lib/utils'
import {
  describeActor,
  describeHandoffEvent,
  formatTime,
} from '../utils/handoffLabels/handoffLabels'

const actorKind = { user: 'You', agent: 'Agent', system: 'Agent Center' } as const

/**
 * The handoff's append-only history in readable lines, newest first. Internal
 * delivery bookkeeping is left out; who acted (the person, an agent, or
 * Agent Center) is shown on each line.
 */
export function HandoffTimeline(props: {
  events: HandoffEvent[]
  conversations: Record<string, HandoffConversationRef>
}) {
  const lines = props.events
    .flatMap((event) => {
      const { text } = describeHandoffEvent({ event })
      return text ? [{ event, text }] : []
    })
    .reverse()
  if (!lines.length)
    return <p className='text-[11px] text-muted-foreground'>No history yet.</p>
  return (
    <ol className='flex min-w-0 flex-col gap-1' data-testid='handoff-timeline'>
      {lines.map(({ event, text }) => {
        const actor = describeActor({
          actor: event.actor,
          conversations: props.conversations,
        })
        return (
          <li key={event.id} className='flex min-w-0 gap-2 text-[11px]'>
            <span className='w-14 shrink-0 text-muted-foreground tabular-nums'>
              {formatTime({ value: event.occurredAt }).text}
            </span>
            <span className='min-w-0 flex-1'>
              <span className='text-pretty [overflow-wrap:anywhere]'>{text}</span>
              <span
                className={cn(
                  'block truncate text-muted-foreground',
                  actor.kind === 'user' && 'text-info',
                )}
                title={actor.label}
              >
                {actorKind[actor.kind]}
                {actor.kind === 'system' ? '' : ` · ${actor.label}`}
              </span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
