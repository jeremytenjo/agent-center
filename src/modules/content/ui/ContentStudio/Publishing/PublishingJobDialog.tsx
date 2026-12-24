import useSWR from 'swr'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../../components/ui/dialog'
import { StudioError } from '../StudioControls'
import { PublicationEvidenceFields } from './PublicationEvidenceFields'
import {
  publishingApi,
  type PublishingCatalog,
  type PublishingJob,
} from './publishingApi'
import { desktopBridge } from '../../../../../utils/host/host/host'
import {
  usePublishingJobActions,
  type PublishingJobDetail,
} from './usePublishingJobActions/usePublishingJobActions'
import {
  JobActions,
  JobParts,
  MarkdownChanges,
  RescheduleFields,
} from './PublishingJobDialogParts/PublishingJobDialogParts'

export const publishingJobStatuses: Record<PublishingJob['status'], string> = {
  ready: 'Ready',
  scheduled: 'Scheduled',
  preparing: 'Preparing',
  publishing: 'Publishing',
  published: 'Published',
  draft: 'Remote draft',
  partial: 'Partially published',
  failed: 'Failed',
  reconcile: 'Needs reconciliation',
  recording: 'Recording evidence',
  cancelled: 'Cancelled',
  missed: 'Missed schedule',
  updating: 'Updating',
  removing: 'Deleting',
  removed: 'Deleted',
}

export function publishingJobTime(props: { job: PublishingJob }): { time: string } {
  const job = props.job
  return {
    time: new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: job.timeZone,
    }).format(new Date(job.scheduledAt ?? job.parts[0]?.at ?? job.dueAt)),
  }
}

/** One publishing job of a post: its history and the actions it allows. */
export function PublishingJobDialog(props: {
  job?: PublishingJob
  catalog?: PublishingCatalog
  onClose: () => void
  onChanged: () => Promise<unknown>
}) {
  const jobDetail = useSWR<PublishingJobDetail>(
    props.job ? ['publishing-job', props.job.projectId, props.job.id] : null,
    () =>
      publishingApi({
        body: {
          operation: 'details',
          projectId: props.job?.projectId,
          jobId: props.job?.id,
        },
      }),
    { refreshInterval: 4000 },
  )
  const job = jobDetail.data?.job ?? props.job
  const native = Boolean(desktopBridge()?.confirmPublishing)
  const destination = props.catalog?.destinations.find(
    (item) => item.id === job?.destination,
  )
  const capabilities = destination?.capabilities ?? []
  const accountName = (id: string | null) =>
    id
      ? (props.catalog?.accounts.find((item) => item.id === id)?.displayName ??
        'Previously connected account')
      : 'Manual'
  const { working, failure, feedback, action, reschedule, editLive } =
    usePublishingJobActions({
      job,
      detail: jobDetail.data,
      mutateDetail: jobDetail.mutate,
      onChanged: props.onChanged,
      onClose: props.onClose,
    })
  const disabled = !native || working

  const live = job && ['published', 'draft'].includes(job.status)
  const payloadText = jobDetail.data?.job.payload.text.join('\n\n').trimEnd()
  const current = jobDetail.data?.current
  return (
    <Dialog
      open={Boolean(job)}
      onOpenChange={(open) => {
        if (!open && !working) props.onClose()
      }}
    >
      {job && (
        <DialogContent className='max-h-[85vh] overflow-auto'>
          <DialogHeader>
            <DialogTitle>{destination?.label ?? job.destination}</DialogTitle>
            <DialogDescription>
              {accountName(job.accountId)} · {publishingJobStatuses[job.status]}
            </DialogDescription>
          </DialogHeader>
          <div className='flex flex-col gap-2 text-sm'>
            <p>
              {publishingJobTime({ job }).time} · {job.attempts} attempts
            </p>
            <p className='text-xs text-muted-foreground'>
              Approved preview {job.fingerprint.slice(0, 12)}
            </p>
            {job.diagnostic && <p>{job.diagnostic}</p>}
            <JobParts job={job} />
            {jobDetail.data?.job.payload.text.map((part, index) => (
              <pre
                key={index}
                className='max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 text-xs'
              >
                {part}
              </pre>
            ))}
            {current &&
              payloadText !== undefined &&
              current.body.trimEnd() !== payloadText && (
                <MarkdownChanges
                  payloadText={payloadText}
                  currentBody={current.body.trimEnd()}
                />
              )}
            {job.accountId && ['scheduled', 'missed', 'ready'].includes(job.status) && (
              <RescheduleFields
                job={job}
                disabled={disabled}
                onReschedule={(schedule) => void reschedule(schedule)}
              />
            )}
            <StudioError error={failure ?? jobDetail.error} />
            {feedback && <p role='status'>{feedback}</p>}
            <JobActions
              job={job}
              disabled={disabled}
              live={Boolean(live)}
              capabilities={capabilities}
              payloadParts={jobDetail.data?.job.payload.text.length}
              current={current}
              payloadText={payloadText}
              action={(request) => void action(request)}
              editLive={(publishDraft) => void editLive(publishDraft)}
            />
            {job.status === 'reconcile' &&
              job.accountId &&
              job.parts.length < (jobDetail.data?.job.payload.text.length ?? 0) && (
                <PublicationEvidenceFields
                  disabled={disabled}
                  label='Record confirmed remote result'
                  onConfirm={(evidence) =>
                    void action({
                      operation: 'reconcile',
                      projectId: job.projectId,
                      jobId: job.id,
                      evidence,
                    })
                  }
                />
              )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}
