import { CalendarClockIcon, PlayIcon } from 'lucide-react'

import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Switch } from '../../../../components/ui/switch'
import type { ScheduledAgentView } from '../../../../schemas/scheduledAgent.schema'
import { formatNextRun } from '../../../jobs/core/formatNextRun/formatNextRun'
import { openConversation } from '../../../conversations/lib/openConversation/openConversation'
import { useScheduledAgent } from '../../lib/useScheduledAgent/useScheduledAgent'

function ScheduleStatus(props: { view: ScheduledAgentView; currentId?: string }) {
  const { view } = props
  const lastRun = view.runs[0]
  return (
    <div className='flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs text-muted-foreground'>
      <code className='truncate'>{view.folder}</code>
      {view.schedule ? <Badge variant='secondary'>{view.schedule.title}</Badge> : null}
      <span>
        {view.state === 'paused'
          ? 'Paused on this Mac'
          : view.nextAt
            ? `Next: ${formatNextRun({ at: view.nextAt }).text}`
            : 'No upcoming run'}
      </span>
      {lastRun?.conversationId && lastRun.conversationId !== props.currentId ? (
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

/** The bar's frame: the schedule icon and one row of content. */
export function ScheduleRow(props: { children: React.ReactNode }) {
  return (
    <div className='flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 px-3 py-2'>
      <CalendarClockIcon
        aria-hidden='true'
        className='size-4 shrink-0 text-muted-foreground'
      />
      {props.children}
    </div>
  )
}

/** Shown in a setup conversation until the agent has written its schedule. */
export function ScheduleWaiting() {
  return (
    <ScheduleRow>
      <p className='min-w-0 flex-1 text-xs text-pretty text-muted-foreground'>
        Not scheduled yet. Tell the agent how often to run and what to do.
      </p>
    </ScheduleRow>
  )
}

/**
 * The strip above a Scheduled agent's conversations: its tracked folder,
 * schedule and next run, with pause (on this Mac) and run now.
 */
export function ScheduledAgentBar(props: { agentId: string; conversationId?: string }) {
  const agent = useScheduledAgent({ agentId: props.agentId })
  const { view } = agent
  if (!view) return agent.error ? <ErrorMessage size='sm' message={agent.error} /> : null
  return (
    <div className='flex shrink-0 flex-col gap-2' aria-label='Schedule' role='region'>
      {view.state === 'waiting' || view.state === 'invalid' ? (
        <ScheduleWaiting />
      ) : (
        <ScheduleRow>
          <ScheduleStatus view={view} currentId={props.conversationId} />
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
        </ScheduleRow>
      )}
      {view.problem ? <ErrorMessage size='sm' message={view.problem} /> : null}
      {agent.error ? <ErrorMessage size='sm' message={agent.error} /> : null}
    </div>
  )
}
