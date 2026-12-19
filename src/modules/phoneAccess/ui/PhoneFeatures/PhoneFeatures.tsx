import useSWR from 'swr'
import { AlertTriangle, ChevronRight } from 'lucide-react'

import { Badge } from '../../../../components/ui/badge'
import { Progress } from '../../../../components/ui/progress'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState, StatusBadge } from '../../../../components/ui/Ui'
import { apiGet } from '../../../../utils/api'
import { phoneHref } from '../phoneRoute/phoneRoute'

export type PhoneFeatureSummary = {
  id: string
  title: string
  description: string
  status: string
  approval: { approved: boolean; stale: boolean; pendingDecisionCount: number }
  taskProgress: { total: number; verified: number }
  blockerCount: number
}

/** A project's features, read-only: status, approval/blockers, and task progress. */
export function PhoneFeatures(props: { projectId: string }) {
  const features = useSWR(
    [props.projectId, '/api/features'],
    ([, path]) => apiGet<{ features: PhoneFeatureSummary[] }>({ path }),
    { refreshInterval: 10_000 },
  )
  return (
    <main className='flex flex-col gap-2.5 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]'>
      {features.error ? (
        <ErrorState
          message={
            features.error instanceof Error
              ? features.error.message
              : String(features.error)
          }
          onRetry={() => void features.mutate()}
        />
      ) : !features.data ? (
        [0, 1, 2].map((index) => (
          <div
            key={index}
            className='flex min-h-20 items-center gap-3 rounded-xl border bg-card px-4 py-3.5'
          >
            <div className='flex min-w-0 flex-1 flex-col gap-2'>
              <Skeleton className='h-4 w-2/3' />
              <Skeleton className='h-5 w-20 rounded-full' />
              <div className='flex items-center gap-2.5'>
                <Skeleton className='h-1.5 flex-1 rounded-full' />
                <Skeleton className='h-3 w-8 shrink-0' />
              </div>
            </div>
            <Skeleton className='size-4 shrink-0 rounded-sm opacity-50' />
          </div>
        ))
      ) : features.data.features.length === 0 ? (
        <p className='p-8 text-center text-sm text-pretty text-muted-foreground'>
          This project has no features yet.
        </p>
      ) : (
        features.data.features.map((feature) => {
          const total = feature.taskProgress.total
          const percent =
            total > 0 ? Math.round((feature.taskProgress.verified / total) * 100) : 0
          const needsApproval = !feature.approval.approved || feature.approval.stale
          return (
            <a
              key={feature.id}
              href={phoneHref({
                name: 'feature',
                projectId: props.projectId,
                featureId: feature.id,
              })}
              className='flex min-h-20 touch-manipulation items-center gap-3 rounded-xl border bg-card px-4 py-3.5 transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            >
              <span className='flex min-w-0 flex-1 flex-col gap-2'>
                <span className='truncate text-[15px] font-medium'>{feature.title}</span>
                <span className='flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground'>
                  <StatusBadge status={feature.status} />
                  {feature.blockerCount > 0 ? (
                    <Badge variant='destructive'>
                      {feature.blockerCount} blocker
                      {feature.blockerCount === 1 ? '' : 's'}
                    </Badge>
                  ) : null}
                  {needsApproval ? (
                    <span className='inline-flex items-center gap-1 text-warning'>
                      <AlertTriangle aria-hidden='true' className='size-3' />
                      Needs approval
                    </span>
                  ) : null}
                </span>
                {total > 0 ? (
                  <span className='flex items-center gap-2.5'>
                    <Progress value={percent} className='h-1.5 flex-1' />
                    <span className='shrink-0 text-[11px] tabular-nums text-muted-foreground'>
                      {feature.taskProgress.verified}/{total}
                    </span>
                  </span>
                ) : null}
              </span>
              <ChevronRight
                aria-hidden='true'
                className='size-4 shrink-0 text-muted-foreground'
              />
            </a>
          )
        })
      )}
    </main>
  )
}
