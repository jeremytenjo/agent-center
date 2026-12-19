import { Card, CardContent, CardHeader } from '../../../components/ui/card'
import { Skeleton } from '../../../components/ui/skeleton'

export function ConversationSkeleton(props?: { compact?: boolean }) {
  const compact = Boolean(props?.compact)
  return (
    <div
      role='status'
      aria-label='Loading conversation'
      className={compact ? 'flex min-h-0 flex-1 flex-col gap-4' : 'flex flex-col gap-4'}
    >
      <span className='sr-only'>Loading conversation…</span>
      <div
        aria-hidden='true'
        className={compact ? 'flex min-h-0 flex-1 flex-col gap-5' : 'flex flex-col gap-5'}
      >
        <div className='ml-auto max-w-[85%]'>
          <Skeleton className='h-9 w-24 rounded-2xl' />
        </div>
        <div className='flex flex-col gap-2'>
          <Skeleton className='h-4 w-full' />
          <Skeleton className='h-4 w-4/5' />
        </div>
        <div className='ml-auto max-w-[85%]'>
          <Skeleton className='h-9 w-32 rounded-2xl' />
        </div>
        <div className='flex flex-col gap-2'>
          <Skeleton className='h-4 w-11/12' />
          <Skeleton className='h-4 w-3/5' />
        </div>
      </div>
      <Skeleton aria-hidden='true' className='h-24 w-full shrink-0 rounded-xl' />
    </div>
  )
}

export function FeatureListSkeleton() {
  return (
    <div role='status' aria-label='Loading features' className='flex flex-col gap-3'>
      <span className='sr-only'>Loading features…</span>
      <Skeleton className='h-8 w-full' aria-hidden='true' />
      <div aria-hidden='true' className='flex flex-col gap-1.5'>
        {[0, 1, 2, 3, 4].map((item) => (
          <Skeleton key={item} className='h-14 w-full rounded-xl' />
        ))}
      </div>
    </div>
  )
}

export function AgentCenterSkeleton(props?: { compact?: boolean }) {
  const compact = Boolean(props?.compact)
  return (
    <div role='status' aria-label='Loading agent runs' className='flex flex-col gap-6'>
      <span className='sr-only'>Loading agent runs…</span>
      {!compact ? (
        <div aria-hidden='true' className='flex items-start justify-between gap-3'>
          <div className='flex flex-col gap-2'>
            <Skeleton className='h-9 w-48' />
            <Skeleton className='h-4 w-64' />
          </div>
          <Skeleton className='h-8 w-28' />
        </div>
      ) : null}
      <div
        aria-hidden='true'
        className={compact ? 'flex flex-col gap-4' : 'grid gap-4 lg:grid-cols-2'}
      >
        {!compact ? (
          <Card>
            <CardHeader>
              <Skeleton className='h-4 w-16' />
            </CardHeader>
            <CardContent className='flex flex-col gap-2'>
              {[0, 1, 2, 3].map((item) => (
                <div
                  key={item}
                  className='flex items-center justify-between gap-3 rounded-md border border-border p-3'
                >
                  <div className='flex flex-1 flex-col gap-2'>
                    <Skeleton className='h-4 w-1/2' />
                    <Skeleton className='h-3 w-3/4' />
                  </div>
                  <Skeleton className='h-5 w-20' />
                </div>
              ))}
            </CardContent>
          </Card>
        ) : null}
        <Card>
          <CardHeader>
            <Skeleton className='h-4 w-28' />
          </CardHeader>
          <CardContent>
            <Skeleton className='h-4 w-2/3' />
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
