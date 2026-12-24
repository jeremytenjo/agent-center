import { useId, useState } from 'react'
import { diffLines } from 'diff'
import { Badge } from '../../../../../../components/ui/badge'
import { Button } from '../../../../../../components/ui/button'
import { Field, FieldGroup, FieldLabel } from '../../../../../../components/ui/field'
import { Input } from '../../../../../../components/ui/input'
import type { PublishingRequest } from '../../../../../../schemas/publishing.schema'
import { StudioText } from '../../StudioControls'
import type { PublishingJob } from '../publishingApi'

const cancellable = ['scheduled', 'ready', 'preparing', 'failed', 'missed']

export function JobParts(props: { job: PublishingJob }) {
  const { job } = props
  return (
    <>
      {job.parts.map((part, index) => (
        <div key={index} className='flex flex-wrap gap-2'>
          {part.url ? (
            <a href={part.url} target='_blank' rel='noreferrer' className='underline'>
              {part.id ?? 'Publication link'}
            </a>
          ) : (
            <span>{part.id}</span>
          )}
          <Badge variant='outline'>{part.verification.replaceAll('-', ' ')}</Badge>
        </div>
      ))}
    </>
  )
}

/** A line diff from the approved text to the post's current Markdown. */
export function MarkdownChanges(props: { payloadText: string; currentBody: string }) {
  const { payloadText } = props
  return (
    <details>
      <summary className='cursor-pointer'>Changes in current Markdown</summary>
      <pre className='my-2 max-h-44 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-2 text-xs'>
        {diffLines(payloadText, props.currentBody).map((change, index) => (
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
        ))}
      </pre>
    </details>
  )
}

export function RescheduleFields(props: {
  job: PublishingJob
  disabled: boolean
  onReschedule: (schedule: { local: string; timeZone: string }) => void
}) {
  const [replaceAt, setReplaceAt] = useState('')
  const [replaceZone, setReplaceZone] = useState(
    () => props.job.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  )
  const scheduleId = useId()
  return (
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
        <StudioText label='Time zone' value={replaceZone} onChange={setReplaceZone} />
        <Button
          variant='outline'
          size='sm'
          className='self-start'
          disabled={props.disabled || !replaceAt || !replaceZone}
          onClick={() => props.onReschedule({ local: replaceAt, timeZone: replaceZone })}
        >
          Approve new time
        </Button>
      </FieldGroup>
    </details>
  )
}

/** The actions the job's status, account and destination allow. */
export function JobActions(props: {
  job: PublishingJob
  disabled: boolean
  live: boolean
  capabilities: string[]
  payloadParts: number | undefined
  current: { title: string; body: string } | undefined
  payloadText: string | undefined
  action: (request: PublishingRequest) => void
  editLive: (publishDraft: boolean) => void
}) {
  const { job, live, capabilities, current, payloadText, action, editLive } = props
  return (
    <div className='flex flex-wrap gap-2'>
      {cancellable.includes(job.status) && !job.parts.length && (
        <Button
          variant='outline'
          disabled={props.disabled}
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
          (job.parts.length >= (props.payloadParts ?? Infinity) ||
            (!job.accountId && job.parts.length > 0)))) && (
        <Button
          variant='outline'
          size='sm'
          disabled={props.disabled}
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
                props.disabled ||
                !current ||
                (current.title === job.title && current.body.trimEnd() === payloadText)
              }
              onClick={() => void editLive(false)}
            >
              Apply saved changes
            </Button>
            {job.status === 'draft' && (
              <Button
                variant='outline'
                size='sm'
                disabled={props.disabled}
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
            disabled={props.disabled}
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
          disabled={props.disabled}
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
  )
}
