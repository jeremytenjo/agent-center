import { CalendarClockIcon, PlayIcon, Trash2Icon } from 'lucide-react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '../../../../components/ui/alert-dialog'
import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Switch } from '../../../../components/ui/switch'
import type { ScheduledAgentView } from '../../../../schemas/scheduledAgent.schema'
import { formatNextRun } from '../../../jobs/core/formatNextRun/formatNextRun'
import { openConversation } from '../../../conversations/lib/openConversation/openConversation'
import { useScheduledAgent } from '../../lib/useScheduledAgent/useScheduledAgent'

function ScheduleStatus(props: { view: ScheduledAgentView }) {
  const { view } = props
  const lastRun = view.runs[0]
  return (
    <div className='flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs text-muted-foreground'>
      {view.schedule ? <Badge variant='secondary'>{view.schedule.title}</Badge> : null}
      <span>
        {view.state === 'paused'
          ? 'Paused'
          : view.nextAt
            ? `Next: ${formatNextRun({ at: view.nextAt }).text}`
            : 'No upcoming run'}
      </span>
      {lastRun?.conversationId ? (
        <Button
          variant='link'
          size='xs'
          className='h-auto p-0 text-xs'
          onClick={() =>
            openConversation({ conversationId: lastRun.conversationId ?? '' })
          }
        >
          Open last run
        </Button>
      ) : lastRun?.outcome === 'failed' ? (
        <span className='text-destructive'>Last run failed to start</span>
      ) : null}
    </div>
  )
}

function RemoveSchedule(props: { busy: boolean; onRemove: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant='ghost' size='xs' disabled={props.busy}>
          <Trash2Icon data-icon='inline-start' />
          Remove
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove this schedule?</AlertDialogTitle>
          <AlertDialogDescription>
            It stops running. TASK.md, its memory and the run history stay, so you can ask
            the agent to schedule it again.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant='destructive' onClick={props.onRemove}>
            Remove
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * The strip above a Scheduled agent's setup conversation: its schedule, the
 * next run, and pause, run now and remove.
 */
export function ScheduledAgentBar(props: { agentId: string }) {
  const agent = useScheduledAgent({ agentId: props.agentId })
  const { view } = agent
  if (!view) return agent.error ? <ErrorMessage size='sm' message={agent.error} /> : null
  return (
    <div className='flex shrink-0 flex-col gap-2' aria-label='Schedule' role='region'>
      <div className='flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-3 py-2'>
        <CalendarClockIcon
          aria-hidden='true'
          className='size-4 shrink-0 text-muted-foreground'
        />
        {view.state === 'waiting' || view.state === 'invalid' ? (
          <p className='min-w-0 flex-1 text-xs text-pretty text-muted-foreground'>
            Not scheduled yet. Tell the agent how often to run and what to do.
          </p>
        ) : (
          <>
            <ScheduleStatus view={view} />
            <Switch
              checked={view.state === 'on'}
              disabled={agent.busy}
              onCheckedChange={(on) => void agent.setPaused(!on)}
              aria-label='Schedule on'
            />
            <Button
              variant='outline'
              size='xs'
              disabled={agent.busy}
              onClick={() =>
                void agent.runNow().then((conversationId) => {
                  if (conversationId) openConversation({ conversationId })
                })
              }
            >
              <PlayIcon data-icon='inline-start' />
              Run now
            </Button>
            <RemoveSchedule busy={agent.busy} onRemove={() => void agent.remove()} />
          </>
        )}
      </div>
      {view.problem ? <ErrorMessage size='sm' message={view.problem} /> : null}
      {agent.error ? <ErrorMessage size='sm' message={agent.error} /> : null}
    </div>
  )
}

/** The line above a scheduled run's conversation, back to the agent that scheduled it. */
export function ScheduledRunNote(props: { agentId: string }) {
  return (
    <div className='flex shrink-0 items-center gap-2 text-xs text-muted-foreground'>
      <CalendarClockIcon aria-hidden='true' className='size-4 shrink-0' />
      <span>A scheduled run.</span>
      <Button
        variant='link'
        size='xs'
        className='h-auto p-0 text-xs'
        onClick={() => openConversation({ conversationId: props.agentId })}
      >
        Open schedule
      </Button>
    </div>
  )
}
