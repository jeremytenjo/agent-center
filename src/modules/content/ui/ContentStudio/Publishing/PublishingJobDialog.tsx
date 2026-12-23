import { useId, useState } from 'react'
import { diffLines } from 'diff'
import useSWR from 'swr'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../../components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '../../../../../components/ui/field'
import { Input } from '../../../../../components/ui/input'
import type { PublishingRequest } from '../../../../../schemas/publishing.schema'
import type { PublishingPayload } from '../../../core/publishing/publishingAdapters/publishingAdapters'
import { StudioError, StudioText } from '../StudioControls'
import { scheduledPublicationTime } from './utils/scheduledPublicationTime'
import { PublicationEvidenceFields } from './PublicationEvidenceFields'
import {
  confirmPublishing,
  publishingApi,
  type PublicationPreview,
  type PublishingCatalog,
  type PublishingJob,
} from './publishingApi'
import { desktopBridge } from '../../../../../utils/host/host/host'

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
const cancellable = ['scheduled', 'ready', 'preparing', 'failed', 'missed']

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
  const [replaceAt, setReplaceAt] = useState('')
  const [replaceZone, setReplaceZone] = useState(
    () => props.job?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  )
  const [working, setWorking] = useState(false)
  const [failure, setFailure] = useState<unknown>()
  const [feedback, setFeedback] = useState('')
  const scheduleId = useId()
  const jobDetail = useSWR<{
    job: PublishingJob & { payload: PublishingPayload }
    current?: { title: string; body: string }
  }>(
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

  async function run(operation: () => Promise<string | undefined>) {
    setWorking(true)
    setFailure(undefined)
    setFeedback('')
    try {
      const message = await operation()
      if (message) setFeedback(message)
      await Promise.all([props.onChanged(), jobDetail.mutate()])
    } catch (error) {
      setFailure(error)
    } finally {
      setWorking(false)
    }
  }

  const action = (request: PublishingRequest) =>
    run(async () => {
      const { result } = await confirmPublishing({ request })
      if (result.cancelled) return undefined
      return result.verified === false
        ? 'The provider could not verify the recorded publication.'
        : 'Publishing action confirmed.'
    })

  const preview = async (selection: Record<string, unknown>) => {
    const { preview } = await publishingApi<{ preview: PublicationPreview }>({
      body: { operation: 'preview', selection },
    })
    if (preview.errors.length) throw new Error(preview.errors.join(' '))
    return { preview }
  }

  const reschedule = () =>
    run(async () => {
      const source = jobDetail.data?.job.payload
      if (!job || !source?.accountId) return undefined
      const timing = scheduledPublicationTime({ local: replaceAt, timeZone: replaceZone })
      const selection = {
        projectId: job.projectId,
        contentId: job.contentId,
        destination: job.destination,
        accountId: source.accountId,
        media: source.media.map((item) => item.name),
        options: source.options,
        segments: source.text.length > 1 ? source.text : undefined,
        ...timing,
      }
      const { preview: next } = await preview(selection)
      if (next.payload.revision !== source.revision)
        throw new Error(
          'The saved content changed. Cancel the old job and review a new preview.',
        )
      const { result } = await confirmPublishing({
        request: {
          operation: 'reschedule',
          jobId: job.id,
          selection,
          fingerprint: next.fingerprint,
        },
      })
      if (result.cancelled) return undefined
      props.onClose()
      return 'The replacement schedule was authorized.'
    })

  const editLive = (publishDraft: boolean) =>
    run(async () => {
      const source = jobDetail.data?.job.payload
      if (!job || !source?.accountId) return undefined
      const selection = {
        projectId: job.projectId,
        contentId: job.contentId,
        destination: job.destination,
        accountId: source.accountId,
        media: source.media.map((item) => item.name),
        options: publishDraft ? { ...source.options, draft: false } : source.options,
      }
      const { preview: next } = await preview(selection)
      const { result } = await confirmPublishing({
        request: {
          operation: 'update',
          jobId: job.id,
          selection,
          fingerprint: next.fingerprint,
        },
      })
      if (result.cancelled) return undefined
      return publishDraft
        ? 'The remote draft was published.'
        : 'The live publication was updated.'
    })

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
            {job.parts.map((part, index) => (
              <div key={index} className='flex flex-wrap gap-2'>
                {part.url ? (
                  <a
                    href={part.url}
                    target='_blank'
                    rel='noreferrer'
                    className='underline'
                  >
                    {part.id ?? 'Publication link'}
                  </a>
                ) : (
                  <span>{part.id}</span>
                )}
                <Badge variant='outline'>{part.verification.replaceAll('-', ' ')}</Badge>
              </div>
            ))}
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
                <details>
                  <summary className='cursor-pointer'>
                    Changes in current Markdown
                  </summary>
                  <pre className='my-2 max-h-44 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 text-xs'>
                    {diffLines(payloadText, current.body.trimEnd()).map(
                      (change, index) => (
                        <span
                          key={index}
                          className={
                            change.added
                              ? 'text-success'
                              : change.removed
                                ? 'text-destructive'
                                : undefined
                          }
                        >
                          {change.added || change.removed
                            ? change.value
                                .split('\n')
                                .map((line) => (change.added ? '+ ' : '− ') + line)
                                .join('\n')
                            : change.value}
                        </span>
                      ),
                    )}
                  </pre>
                </details>
              )}
            {job.accountId && ['scheduled', 'missed', 'ready'].includes(job.status) && (
              <details>
                <summary className='cursor-pointer'>Reschedule</summary>
                <FieldGroup className='mt-2 gap-2'>
                  <Field>
                    <FieldLabel htmlFor={scheduleId}>New date and time</FieldLabel>
                    <Input
                      id={scheduleId}
                      type='datetime-local'
                      value={replaceAt}
                      onChange={(event) => setReplaceAt(event.target.value)}
                    />
                  </Field>
                  <StudioText
                    label='Time zone'
                    value={replaceZone}
                    onChange={setReplaceZone}
                  />
                  <Button
                    variant='outline'
                    size='sm'
                    className='self-start'
                    disabled={!native || working || !replaceAt || !replaceZone}
                    onClick={() => void reschedule()}
                  >
                    Approve new time
                  </Button>
                </FieldGroup>
              </details>
            )}
            <StudioError error={failure ?? jobDetail.error} />
            {feedback && <p role='status'>{feedback}</p>}
            <div className='flex flex-wrap gap-2'>
              {cancellable.includes(job.status) && !job.parts.length && (
                <Button
                  variant='outline'
                  disabled={!native || working}
                  size='sm'
                  onClick={() =>
                    void action({
                      operation: 'cancel',
                      projectId: job.projectId,
                      jobId: job.id,
                    })
                  }
                >
                  Cancel job
                </Button>
              )}
              {(job.status === 'partial' ||
                (job.status === 'reconcile' &&
                  (job.parts.length >=
                    (jobDetail.data?.job.payload.text.length ?? Infinity) ||
                    (!job.accountId && job.parts.length > 0)))) && (
                <Button
                  variant='outline'
                  size='sm'
                  disabled={!native || working}
                  onClick={() =>
                    void action({
                      operation: 'recover',
                      projectId: job.projectId,
                      jobId: job.id,
                    })
                  }
                >
                  {job.status === 'partial'
                    ? 'Continue remaining thread'
                    : 'Retry recording evidence'}
                </Button>
              )}
              {live &&
                job.accountId &&
                job.parts.length === 1 &&
                capabilities.includes('update') && (
                  <>
                    <Button
                      variant='outline'
                      size='sm'
                      disabled={
                        !native ||
                        working ||
                        !current ||
                        (current.title === job.title &&
                          current.body.trimEnd() === payloadText)
                      }
                      onClick={() => void editLive(false)}
                    >
                      Apply saved changes
                    </Button>
                    {job.status === 'draft' && (
                      <Button
                        variant='outline'
                        size='sm'
                        disabled={!native || working}
                        onClick={() => void editLive(true)}
                      >
                        Publish remote draft
                      </Button>
                    )}
                  </>
                )}
              {(live || (job.status === 'removed' && job.diagnostic)) &&
                job.accountId &&
                capabilities.includes('delete') && (
                  <Button
                    variant='destructive'
                    size='sm'
                    disabled={!native || working}
                    onClick={() =>
                      void action({
                        operation: 'remove',
                        projectId: job.projectId,
                        jobId: job.id,
                      })
                    }
                  >
                    {job.status === 'removed'
                      ? 'Retry withdrawal record'
                      : 'Delete live publication'}
                  </Button>
                )}
              {live && job.accountId && capabilities.includes('verification') && (
                <Button
                  variant='outline'
                  size='sm'
                  disabled={!native || working}
                  onClick={() =>
                    void action({
                      operation: 'verify',
                      projectId: job.projectId,
                      jobId: job.id,
                    })
                  }
                >
                  Check remote publication
                </Button>
              )}
            </div>
            {job.status === 'reconcile' &&
              job.accountId &&
              job.parts.length < (jobDetail.data?.job.payload.text.length ?? 0) && (
                <PublicationEvidenceFields
                  disabled={!native || working}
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
