import { ChevronLeftIcon, GitCommitHorizontalIcon, HistoryIcon } from 'lucide-react'

import { Badge, ErrorState, Section } from '../../components/ui/Ui'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
import { Skeleton } from '../../components/ui/skeleton'
import { useApiResource } from '@agent-center/utils/api/useApiResource/useApiResource'

type HistoryResponse = {
  featureId: string
  featureTitle: string
  currentPlanVersion: string
  commits: {
    hash: string
    author: string
    committedAt: string
    subject: string
    body: string
    files: string[]
  }[]
  uncommitted: string[]
}

export function FeatureHistoryPage(props: {
  featureId: string
  onBack: () => void
  refreshKey: number
}) {
  const resource = useApiResource<HistoryResponse>({
    path: `/api/features/${encodeURIComponent(props.featureId)}/history`,
    refreshKey: props.refreshKey,
    events: { types: ['features-changed'], featureId: props.featureId },
  })

  if (resource.loading && !resource.data)
    return (
      <div
        role='status'
        aria-label='Loading feature history'
        className='flex flex-col gap-4'
      >
        <span className='sr-only'>Loading feature history…</span>
        <div aria-hidden='true' className='flex flex-col gap-3'>
          <Skeleton className='h-3 w-40' />
          <Skeleton className='h-9 w-56' />
          <Skeleton className='h-4 w-64' />
        </div>
        <Card aria-hidden='true'>
          <CardHeader>
            <Skeleton className='h-4 w-28' />
          </CardHeader>
          <CardContent className='flex flex-col gap-6'>
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className='flex gap-3'>
                <Skeleton className='size-7 shrink-0 rounded-full' />
                <div className='flex flex-1 flex-col gap-2'>
                  <Skeleton className='h-4 w-2/3' />
                  <Skeleton className='h-3 w-1/2' />
                  <Skeleton className='h-3 w-1/3' />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    )
  if (resource.error && !resource.data)
    return <ErrorState message={resource.error} onRetry={resource.refresh} />
  if (!resource.data)
    return <ErrorState message='No history returned.' onRetry={resource.refresh} />

  const history = resource.data

  return (
    <div className='flex flex-col gap-4'>
      <header>
        <button
          type='button'
          className='mb-2 flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground'
          onClick={props.onBack}
        >
          <ChevronLeftIcon className='size-3' />
          Back to {history.featureTitle}
        </button>
        <div className='flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between'>
          <div>
            <h1 className='flex items-center gap-2 text-2xl font-medium tracking-tight sm:text-3xl'>
              <HistoryIcon className='size-6 text-muted-foreground' />
              Change history
            </h1>
            <p className='mt-1 text-sm text-muted-foreground'>
              Commits affecting <span className='font-mono'>{history.featureId}</span>.
            </p>
          </div>
          <Badge tone='neutral' className='h-7 px-2.5 text-[0.8rem]'>
            Plan {history.currentPlanVersion}
          </Badge>
        </div>
      </header>

      {history.uncommitted.length > 0 ? (
        <Section title='Uncommitted changes'>
          <ul className='flex flex-col gap-1 font-mono text-xs text-muted-foreground'>
            {history.uncommitted.map((entry) => (
              <li key={entry}>{entry}</li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title={`${history.commits.length} changes`}>
        {history.commits.length === 0 ? (
          <p className='text-sm text-muted-foreground'>No committed changes yet.</p>
        ) : (
          <ol className='flex flex-col'>
            {history.commits.map((commit, index) => (
              <li key={commit.hash} className='relative flex gap-3 pb-6 last:pb-0'>
                {index < history.commits.length - 1 ? (
                  <span className='absolute top-7 bottom-0 left-[13px] w-px bg-border' />
                ) : null}
                <span className='relative mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-muted/30'>
                  <GitCommitHorizontalIcon className='size-3.5 text-muted-foreground' />
                </span>
                <div className='min-w-0 flex-1'>
                  <div className='flex flex-wrap items-baseline gap-x-2 gap-y-1'>
                    <h2 className='text-sm font-medium'>{commit.subject}</h2>
                    <span className='text-xs text-muted-foreground'>
                      {new Date(commit.committedAt).toLocaleString()}
                    </span>
                  </div>
                  <div className='mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground'>
                    <span className='font-mono'>{commit.hash.slice(0, 7)}</span>
                    <span>·</span>
                    <span>{commit.author}</span>
                    <span>·</span>
                    <span>
                      {commit.files.length} {commit.files.length === 1 ? 'file' : 'files'}
                    </span>
                  </div>
                  {commit.body ? (
                    <p className='mt-2 text-xs whitespace-pre-wrap text-muted-foreground'>
                      {commit.body}
                    </p>
                  ) : null}
                  {commit.files.length > 0 ? (
                    <details className='mt-2'>
                      <summary className='cursor-pointer text-xs text-muted-foreground'>
                        Changed files
                      </summary>
                      <ul className='mt-1 flex flex-col gap-0.5 font-mono text-xs text-muted-foreground'>
                        {commit.files.map((file) => (
                          <li key={file}>{file}</li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <Button variant='outline' size='sm' className='w-fit' onClick={props.onBack}>
        <ChevronLeftIcon data-icon='inline-start' />
        Back to feature
      </Button>
    </div>
  )
}
