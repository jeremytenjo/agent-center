import { PlayIcon } from 'lucide-react'

import { cn } from 'cn'
import type { JobDetail as JobDetailView } from '../../../../../schemas/job.schema'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import { Skeleton } from '../../../../../components/ui/skeleton'
import { formatNextRun } from '../../utils/jobRunLine/jobRunLine'

export function Heading(props: { children: string }) {
  return <h3 className='text-sm font-medium text-balance'>{props.children}</h3>
}

/** The job page's shape while the job loads. */
export function JobDetailSkeleton() {
  return (
    <div role='status' aria-label='Loading job' className='flex flex-col gap-6'>
      <Skeleton className='h-28 w-full rounded-xl' />
      <div className='flex flex-col gap-3'>
        <div className='flex items-center gap-3'>
          <Skeleton className='size-9 shrink-0 rounded-lg' />
          <Skeleton className='h-7 w-56' />
        </div>
        <div className='flex flex-col gap-1.5'>
          <Skeleton className='h-4 w-full max-w-2xl' />
          <Skeleton className='h-4 w-3/4 max-w-xl' />
        </div>
        <Skeleton className='h-3.5 w-44' />
        <div className='flex flex-wrap items-center gap-2'>
          <Skeleton className='h-8 w-24 rounded-md' />
          <Skeleton className='h-8 w-20 rounded-md' />
        </div>
      </div>
      {[
        ['w-20', 'w-full max-w-2xl', 'w-5/6 max-w-xl'],
        ['w-28', 'w-3/4 max-w-lg', 'w-2/3 max-w-md'],
        ['w-24', 'w-full max-w-xl', 'w-1/2 max-w-sm'],
      ].map(([headingWidth, lineOneWidth, lineTwoWidth], index) => (
        <section key={index} className='flex flex-col gap-2'>
          <Skeleton className={`h-3.5 ${headingWidth}`} />
          <Skeleton className={`h-4 ${lineOneWidth}`} />
          <Skeleton className={`h-4 ${lineTwoWidth}`} />
        </section>
      ))}
    </div>
  )
}

/** The instruction every conversation gets while the habit is on. */
export function JobHabit(props: { habit: string; switchedOn?: string }) {
  return (
    <section className='flex flex-col gap-2'>
      <Heading>What every agent is told while it is on</Heading>
      <p className='rounded-lg bg-muted/40 p-3 text-sm text-pretty whitespace-pre-wrap ring-1 ring-foreground/10'>
        {props.habit}
      </p>
      <p className='text-xs text-muted-foreground'>
        {new TextEncoder().encode(props.habit).length} bytes in every conversation
      </p>
      {props.switchedOn ? (
        <p className='text-xs text-muted-foreground'>
          The file changed since you switched it on. Agents still get the earlier wording;
          switch it off and on to use this one.
        </p>
      ) : null}
    </section>
  )
}

/** The job's schedules, each runnable on its own when there are several. */
export function JobSchedules(props: {
  job: JobDetailView
  busy: boolean
  onRun: (scheduleId: string) => void
}) {
  const { job } = props
  return (
    <section className='flex flex-col gap-2'>
      <Heading>Schedules</Heading>
      <ul className='flex flex-col gap-1 text-sm'>
        {job.schedules.map((schedule) => (
          <li key={schedule.id} className='flex items-center justify-between gap-4'>
            <span>{schedule.title}</span>
            <span className='flex items-center gap-2 text-muted-foreground'>
              {schedule.paused
                ? 'Paused'
                : schedule.nextRunAt
                  ? `Next ${formatNextRun({ at: schedule.nextRunAt }).text.toLowerCase()}`
                  : schedule.cron}
              {job.schedules.length > 1 && job.state !== 'settingUp' ? (
                <Button
                  variant='ghost'
                  size='sm'
                  disabled={props.busy}
                  onClick={() => props.onRun(schedule.id)}
                  aria-label={`Run ${schedule.title}`}
                >
                  <PlayIcon data-icon='inline-start' />
                  Run
                </Button>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** Recent runs, each opening its conversation. */
export function JobRuns(props: {
  runs: JobDetailView['runs']
  onOpen: (conversationId: string) => void
}) {
  return (
    <section className='flex flex-col gap-2'>
      <Heading>Recent runs</Heading>
      <ul className='flex flex-col'>
        {props.runs.map((run) => (
          <li key={`${run.at}-${run.conversationId ?? run.outcome}`}>
            <button
              type='button'
              disabled={!run.conversationId}
              onClick={() => run.conversationId && props.onOpen(run.conversationId)}
              className='flex w-full items-center justify-between gap-4 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:hover:bg-transparent'
            >
              <span
                className={cn('truncate', run.outcome === 'failed' && 'text-destructive')}
              >
                {run.title}
              </span>
              <span className='flex shrink-0 items-center gap-2 text-xs text-muted-foreground'>
                {run.outcome === 'failed' ? (
                  <Badge variant='destructive'>Failed</Badge>
                ) : null}
                {run.working ? <Badge variant='secondary'>Working</Badge> : null}
                {run.needsYou ? <Badge>Needs you</Badge> : null}
                {new Date(run.at).toLocaleDateString(undefined, {
                  day: 'numeric',
                  month: 'short',
                })}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
