import useSWR from 'swr'
import { ChevronRight } from 'lucide-react'

import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState, StatusBadge } from '../../../../components/ui/Ui'
import { apiGet } from '../../../../utils/api'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { PhoneProjectTabs } from '../PhoneProjectTabs/PhoneProjectTabs'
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

/** A project's features, read-only: status and task progress. */
export function PhoneFeatures(props: { projectId: string; projectName: string }) {
  const features = useSWR(
    [props.projectId, '/api/features'],
    ([, path]) => apiGet<{ features: PhoneFeatureSummary[] }>({ path }),
    { refreshInterval: 10_000 },
  )
  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader title={props.projectName} subtitle='Features' backHref='#/' />
      <PhoneProjectTabs projectId={props.projectId} tab='features' />
      <main className='flex flex-col gap-2 p-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]'>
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
          [0, 1, 2].map((index) => <Skeleton key={index} className='h-20 rounded-xl' />)
        ) : features.data.features.length === 0 ? (
          <p className='p-6 text-center text-sm text-pretty text-muted-foreground'>
            This project has no features yet.
          </p>
        ) : (
          features.data.features.map((feature) => (
            <a
              key={feature.id}
              href={phoneHref({
                name: 'feature',
                projectId: props.projectId,
                featureId: feature.id,
              })}
              className='flex min-h-20 items-center gap-3 rounded-xl border bg-card px-4 py-3 active:bg-muted'
            >
              <span className='flex min-w-0 flex-1 flex-col gap-1.5'>
                <span className='truncate font-medium'>{feature.title}</span>
                <span className='flex flex-wrap items-center gap-2 text-xs text-muted-foreground'>
                  <StatusBadge status={feature.status} />
                  {feature.taskProgress.total > 0 ? (
                    <span>
                      {feature.taskProgress.verified}/{feature.taskProgress.total} tasks
                      verified
                    </span>
                  ) : null}
                </span>
              </span>
              <ChevronRight className='size-4 shrink-0 text-muted-foreground' />
            </a>
          ))
        )}
      </main>
    </div>
  )
}
