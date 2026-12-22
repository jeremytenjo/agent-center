import { ArrowLeftIcon, PlayIcon, Trash2Icon } from 'lucide-react'

import { useApiResource } from '@agent-center/utils/api/useApiResource/useApiResource'
import { openConversation } from '@agent-center/modules/conversations/lib/openConversation/openConversation'
import { cn } from 'cn'
import {
  jobDetailResponseSchema,
  type JobDetail as JobDetailView,
} from '../../../../schemas/job.schema'
import { ErrorState } from '../../../../components/ui/Ui'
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
import { Skeleton } from '../../../../components/ui/skeleton'
import { Switch } from '../../../../components/ui/switch'
import { JobExamples } from '../JobExamples/JobExamples'
import { JobMarkdown } from '../JobMarkdown/JobMarkdown'
import { formatNextRun, jobRunLine } from '../utils/jobRunLine/jobRunLine'

const JOB_EVENTS = { types: ['jobs-changed', 'agent-conversations-changed'] }

function Heading(props: { children: string }) {
  return <h3 className='text-sm font-medium text-balance'>{props.children}</h3>
}

function JobActions(props: {
  job: JobDetailView
  busy: boolean
  canManage: boolean
  onAdd: () => void
  onToggle: (on: boolean) => void
  onRun: () => void
  onRemove: () => void
  onOpenConversation?: (conversationId: string) => void
}) {
  const { job } = props
  const open = (conversationId: string) =>
    props.onOpenConversation
      ? props.onOpenConversation(conversationId)
      : openConversation({ conversationId })
  if (job.state === 'add')
    return props.canManage ? (
      <Button onClick={props.onAdd} disabled={props.busy}>
        {job.kind === 'habit' ? 'Switch on' : 'Add and set up'}
      </Button>
    ) : (
      <p className='text-xs text-muted-foreground'>
        Add this job in Agent Center on your Mac.
      </p>
    )
  return (
    <div className='flex flex-wrap items-center gap-2'>
      <Switch
        checked={job.state === 'on' || job.state === 'settingUp'}
        disabled={props.busy}
        onCheckedChange={props.onToggle}
        aria-label={`${job.name} on`}
      />
      {job.kind === 'scheduled' ? (
        <Button
          variant='outline'
          size='sm'
          onClick={props.onRun}
          disabled={props.busy || job.state === 'settingUp'}
          title={job.state === 'settingUp' ? 'Finish setup before running' : undefined}
        >
          <PlayIcon data-icon='inline-start' />
          Run now
        </Button>
      ) : null}
      {job.setupConversationId ? (
        <Button
          variant='ghost'
          size='sm'
          onClick={() => open(job.setupConversationId ?? '')}
        >
          Open setup
        </Button>
      ) : null}
      {props.canManage ? (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant='ghost' size='sm' disabled={props.busy}>
              <Trash2Icon data-icon='inline-start' />
              Remove
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remove {job.name}?</AlertDialogTitle>
              <AlertDialogDescription>
                Its schedules and habit will stop. Its work folder and run history stay if
                you add it again later.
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
      ) : null}
    </div>
  )
}

/** A job's page: what it is, what it sets up, examples, schedules and runs. */
export function JobDetail(props: {
  id: string
  busy: boolean
  canManage?: boolean
  error: string | null
  onBack: () => void
  onAdd: (job: JobDetailView) => void
  onToggle: (job: JobDetailView, on: boolean) => void
  onRun: (job: JobDetailView, scheduleId?: string) => void
  onRemove: (job: JobDetailView) => void
  onOpenConversation?: (conversationId: string) => void
}) {
  const { data, error, refresh } = useApiResource({
    path: `/api/jobs/${props.id}`,
    schema: jobDetailResponseSchema,
    events: JOB_EVENTS,
    pollMs: 30_000,
  })
  const job = data?.job
  const open = (conversationId: string) =>
    props.onOpenConversation
      ? props.onOpenConversation(conversationId)
      : openConversation({ conversationId })
  return (
    <div className='mx-auto flex w-full max-w-3xl flex-col gap-6 p-4 sm:p-6'>
      <Button variant='ghost' size='sm' className='w-fit' onClick={props.onBack}>
        <ArrowLeftIcon data-icon='inline-start' />
        Jobs
      </Button>
      {error ? <ErrorState message={error} onRetry={refresh} /> : null}
      {!job && !error ? (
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
      ) : null}
      {job ? (
        <>
          <div
            className='h-28 rounded-xl bg-muted'
            style={job.color ? { backgroundColor: job.color } : undefined}
          />
          <div className='flex flex-col gap-3'>
            <div className='flex items-center gap-3'>
              <span aria-hidden='true' className='text-3xl'>
                {job.icon}
              </span>
              <h2 className='text-2xl font-semibold text-balance'>{job.name}</h2>
              {job.source === 'custom' ? <Badge variant='outline'>Custom</Badge> : null}
            </div>
            <p className='text-pretty text-muted-foreground'>{job.description}</p>
            <p
              className={cn(
                'text-xs text-muted-foreground',
                job.problem && 'text-destructive',
              )}
            >
              {jobRunLine({ job }).text}
            </p>
            <JobActions
              job={job}
              busy={props.busy}
              canManage={props.canManage !== false}
              onAdd={() => props.onAdd(job)}
              onToggle={(on) => props.onToggle(job, on)}
              onRun={() => props.onRun(job)}
              onRemove={() => props.onRemove(job)}
              onOpenConversation={props.onOpenConversation}
            />
            {props.error ? (
              <p className='text-sm text-destructive'>{props.error}</p>
            ) : null}
          </div>
          {job.about ? (
            <section className='flex flex-col gap-2'>
              <Heading>About</Heading>
              <JobMarkdown text={job.about} className='text-sm' />
            </section>
          ) : null}
          {job.adds.length ? (
            <section className='flex flex-col gap-2'>
              <Heading>What it sets up</Heading>
              <dl className='grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm'>
                {job.adds.map((item) => (
                  <div key={item.label} className='contents'>
                    <dt className='text-muted-foreground'>{item.label}</dt>
                    <dd className='text-pretty'>{item.text}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
          {job.habit ? (
            <section className='flex flex-col gap-2'>
              <Heading>What every agent is told while it is on</Heading>
              <p className='rounded-lg bg-muted/40 p-3 text-sm text-pretty whitespace-pre-wrap ring-1 ring-foreground/10'>
                {job.habit}
              </p>
              <p className='text-xs text-muted-foreground'>
                {new TextEncoder().encode(job.habit).length} bytes in every conversation
              </p>
              {job.habitSwitchedOn ? (
                <p className='text-xs text-muted-foreground'>
                  The file changed since you switched it on. Agents still get the earlier
                  wording; switch it off and on to use this one.
                </p>
              ) : null}
            </section>
          ) : null}
          {job.examples.length ? (
            <section className='flex flex-col gap-2'>
              <Heading>Example</Heading>
              <JobExamples examples={job.examples} />
            </section>
          ) : null}
          {job.schedules.length ? (
            <section className='flex flex-col gap-2'>
              <Heading>Schedules</Heading>
              <ul className='flex flex-col gap-1 text-sm'>
                {job.schedules.map((schedule) => (
                  <li
                    key={schedule.id}
                    className='flex items-center justify-between gap-4'
                  >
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
                          onClick={() => props.onRun(job, schedule.id)}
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
          ) : null}
          {job.runs.length ? (
            <section className='flex flex-col gap-2'>
              <Heading>Recent runs</Heading>
              <ul className='flex flex-col'>
                {job.runs.map((run) => (
                  <li key={`${run.at}-${run.conversationId ?? run.outcome}`}>
                    <button
                      type='button'
                      disabled={!run.conversationId}
                      onClick={() => run.conversationId && open(run.conversationId)}
                      className='flex w-full items-center justify-between gap-4 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:hover:bg-transparent'
                    >
                      <span
                        className={cn(
                          'truncate',
                          run.outcome === 'failed' && 'text-destructive',
                        )}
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
          ) : null}
          {job.file || job.workFolder ? (
            <p className='text-xs text-pretty text-muted-foreground'>
              {job.file ? `Job file: ${job.file}. ` : ''}
              {job.workFolder ? `Work folder: ${job.workFolder}` : ''}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
