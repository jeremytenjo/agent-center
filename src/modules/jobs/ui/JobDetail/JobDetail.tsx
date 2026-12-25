import { ArrowLeftIcon, PlayIcon, Trash2Icon } from 'lucide-react'

import { useApiResource } from '../../../../utils/api/useApiResource/useApiResource'
import { openConversation } from '../../../conversations/lib/openConversation/openConversation'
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
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Switch } from '../../../../components/ui/switch'
import { JobExamples } from '../JobExamples/JobExamples'
import { JobMarkdown } from '../JobMarkdown/JobMarkdown'
import { jobRunLine } from '../utils/jobRunLine/jobRunLine'
import {
  Heading,
  JobDetailSkeleton,
  JobHabit,
  JobRuns,
  JobSchedules,
} from './JobDetailSections/JobDetailSections'

const JOB_EVENTS = { types: ['jobs-changed', 'agent-conversations-changed'] }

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
      {!job && !error ? <JobDetailSkeleton /> : null}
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
            {props.error ? <ErrorMessage message={props.error} /> : null}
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
            <JobHabit habit={job.habit} switchedOn={job.habitSwitchedOn} />
          ) : null}
          {job.examples.length ? (
            <section className='flex flex-col gap-2'>
              <Heading>Example</Heading>
              <JobExamples examples={job.examples} />
            </section>
          ) : null}
          {job.schedules.length ? (
            <JobSchedules
              job={job}
              busy={props.busy}
              onRun={(scheduleId) => props.onRun(job, scheduleId)}
            />
          ) : null}
          {job.runs.length ? <JobRuns runs={job.runs} onOpen={open} /> : null}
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
