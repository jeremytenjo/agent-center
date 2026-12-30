import { useState } from 'react'
import { CalendarClockIcon, ChevronRightIcon } from 'lucide-react'

import { Skeleton } from '../../../../components/ui/skeleton'
import { EmptyState } from '../../../../components/ui/Ui'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { SectionErrorBoundary } from '../../../../components/ui/SectionErrorBoundary/SectionErrorBoundary'
import type { ScheduledAgentView } from '../../../../schemas/scheduledAgent.schema'
import { formatNextRun } from '../../../jobs/core/formatNextRun/formatNextRun'
import { useScheduledAgents } from '../../lib/useScheduledAgents/useScheduledAgents'
import { ScheduledAgentDetail } from '../ScheduledAgentDetail/ScheduledAgentDetail'
import { ScheduledAgentStateBadge } from '../ScheduledAgentStateBadge/ScheduledAgentStateBadge'

function nextRunText(view: ScheduledAgentView): string {
  if (view.state === 'invalid') return view.problem ?? 'schedule.json is invalid.'
  if (view.state === 'paused') return 'Paused'
  return view.nextAt
    ? `Next: ${formatNextRun({ at: view.nextAt }).text}`
    : 'No upcoming run'
}

function ScheduledAgentRow(props: { view: ScheduledAgentView; onOpen: () => void }) {
  const { view } = props
  return (
    <li>
      <button
        type='button'
        onClick={props.onOpen}
        className='flex w-full items-center gap-3 rounded-lg border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none'
      >
        <CalendarClockIcon
          aria-hidden='true'
          className='size-4 shrink-0 text-muted-foreground'
        />
        <span className='flex min-w-0 flex-1 flex-col gap-0.5'>
          <span className='truncate text-sm font-medium'>{view.id}</span>
          <span className='truncate text-xs text-muted-foreground'>
            {[view.schedule?.title, nextRunText(view)].filter(Boolean).join(' · ')}
          </span>
        </span>
        <ScheduledAgentStateBadge state={view.state} />
        <ChevronRightIcon
          aria-hidden='true'
          className='size-4 shrink-0 text-muted-foreground'
        />
      </button>
    </li>
  )
}

function ScheduledAgentsList(props: { onOpen: (id: string) => void }) {
  const { agents, error } = useScheduledAgents()
  if (error) return <ErrorMessage message={error} />
  if (!agents)
    return (
      <div
        role='status'
        aria-label='Loading scheduled agents'
        className='flex flex-col gap-2'
      >
        <Skeleton className='h-16 w-full rounded-lg' />
        <Skeleton className='h-16 w-full rounded-lg' />
      </div>
    )
  if (!agents.length)
    return (
      <EmptyState
        icon={<CalendarClockIcon />}
        title='No scheduled agents yet'
        body='Start a conversation with New Agent and the Scheduled type to run work on a schedule.'
      />
    )
  return (
    <ul aria-label='Scheduled agents' className='flex flex-col gap-2'>
      {agents.map((view) => (
        <ScheduledAgentRow
          key={view.id}
          view={view}
          onOpen={() => props.onOpen(view.id)}
        />
      ))}
    </ul>
  )
}

/**
 * The project's Scheduled tab: every Scheduled agent in its tracked folder,
 * and one agent's prompt and settings once it is opened.
 */
export function ScheduledAgentsPanel() {
  const [openId, setOpenId] = useState<string | null>(null)
  return (
    <div className='mx-auto flex w-full max-w-3xl flex-col gap-4 p-6'>
      {openId ? (
        <SectionErrorBoundary label='Scheduled agent' resetKey={openId}>
          <ScheduledAgentDetail agentId={openId} onBack={() => setOpenId(null)} />
        </SectionErrorBoundary>
      ) : (
        <>
          <header className='flex flex-col gap-1'>
            <h1 className='font-heading text-lg font-medium text-balance'>Scheduled</h1>
            <p className='text-sm text-pretty text-muted-foreground'>
              Agents that run in this project on a schedule.
            </p>
          </header>
          <SectionErrorBoundary label='Scheduled agents'>
            <ScheduledAgentsList onOpen={setOpenId} />
          </SectionErrorBoundary>
        </>
      )}
    </div>
  )
}
