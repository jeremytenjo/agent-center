import { useState } from 'react'
import useSWR from 'swr'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import type { ContentMetadata } from '../../../../../schemas/content.schema'
import { StudioError } from '../StudioControls'
import type { ContentReference } from '../studioApi'
import {
  PublishingJobDialog,
  publishingJobStatuses,
  publishingJobTime,
} from './PublishingJobDialog'
import {
  publishingApi,
  type PublishingCatalog,
  type PublishingJob,
} from './publishingApi'

const publicationLabels: Record<
  ContentMetadata['publications'][number]['status'],
  string
> = {
  draft: 'Remote draft',
  scheduled: 'Scheduled',
  published: 'Published',
  withdrawn: 'Withdrawn',
}

/**
 * A post's own publishing status: where it is live, what is still scheduled,
 * and every job with the actions it allows.
 */
export function PostPublishingJobs(props: {
  reference: ContentReference
  publications: ContentMetadata['publications']
  onChanged: () => void
  onOpenSettings?: () => void
}) {
  const [selected, setSelected] = useState<PublishingJob>()
  const catalog = useSWR<PublishingCatalog>(
    ['publishing-post', props.reference.projectId, props.reference.id],
    () =>
      publishingApi({
        body: {
          operation: 'catalog',
          projectId: props.reference.projectId,
          contentId: props.reference.id,
        },
      }),
    { refreshInterval: 4000 },
  )
  const label = (id: string) =>
    catalog.data?.destinations.find((item) => item.id === id)?.label ?? id
  const jobs = catalog.data?.jobs ?? []
  const pending = jobs.some((job) =>
    ['scheduled', 'ready', 'preparing', 'publishing'].includes(job.status),
  )
  const connected = catalog.data?.accounts.some(
    (account) =>
      account.connected &&
      (!account.projectId || account.projectId === props.reference.projectId),
  )
  return (
    <div className='flex flex-col gap-3'>
      <section aria-label='Publishing status' className='flex flex-col gap-1'>
        <h4 className='text-xs font-medium text-muted-foreground'>
          Status by destination
        </h4>
        {props.publications.length ? (
          <ul className='flex flex-col gap-1'>
            {props.publications.map((item) => (
              <li
                key={item.id ?? item.destination}
                className='flex flex-wrap items-center gap-2 text-sm'
              >
                <span>{label(item.destination)}</span>
                <Badge variant={item.status === 'published' ? 'success' : 'secondary'}>
                  {publicationLabels[item.status]}
                </Badge>
                {item.url && (
                  <a
                    href={item.url}
                    target='_blank'
                    rel='noreferrer'
                    className='text-xs underline'
                  >
                    Open
                  </a>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-sm text-muted-foreground'>Not published anywhere yet.</p>
        )}
      </section>
      <section aria-label='Publishing jobs' className='flex flex-col gap-1'>
        <h4 className='text-xs font-medium text-muted-foreground'>Jobs</h4>
        <StudioError error={catalog.error} />
        {jobs.length ? (
          <ul className='flex flex-col gap-1'>
            {jobs.map((job) => (
              <li key={job.id} className='flex flex-wrap items-center gap-2 text-sm'>
                <Button
                  variant='link'
                  size='sm'
                  className='h-auto p-0'
                  onClick={() => setSelected(job)}
                >
                  {label(job.destination)}
                </Button>
                <Badge
                  variant={
                    ['failed', 'missed', 'reconcile'].includes(job.status)
                      ? 'destructive'
                      : 'secondary'
                  }
                >
                  {publishingJobStatuses[job.status]}
                </Badge>
                <span className='text-xs text-muted-foreground'>
                  {publishingJobTime({ job }).time}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-sm text-muted-foreground'>
            {catalog.isLoading ? 'Loading publishing jobs…' : 'No publishing jobs yet.'}
          </p>
        )}
        {pending && catalog.data?.scheduler && (
          <p className='text-xs text-pretty text-muted-foreground'>
            Jobs have a 15-minute window and need an awake host, network access and valid
            credentials.{' '}
            {catalog.data.scheduler.installed
              ? 'The local background scheduler is enabled.'
              : 'Keep Agent Center open or enable the local background scheduler.'}
            {catalog.data.scheduler.diagnostic && ' ' + catalog.data.scheduler.diagnostic}
          </p>
        )}
      </section>
      {catalog.data && !connected && props.onOpenSettings && (
        <p className='text-xs text-muted-foreground'>
          No connected publishing account.{' '}
          <Button
            variant='link'
            size='sm'
            className='h-auto p-0 text-xs'
            onClick={props.onOpenSettings}
          >
            Connect one in Content Studio Settings
          </Button>
        </p>
      )}
      <PublishingJobDialog
        key={selected?.id}
        job={selected}
        catalog={catalog.data}
        onClose={() => setSelected(undefined)}
        onChanged={async () => {
          await catalog.mutate()
          props.onChanged()
        }}
      />
    </div>
  )
}
