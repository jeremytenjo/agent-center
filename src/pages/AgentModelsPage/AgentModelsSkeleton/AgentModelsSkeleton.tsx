import { Card } from '../../../components/ui/card'
import { Skeleton } from '../../../components/ui/skeleton'

export function DefaultModelRowSkeleton() {
  return (
    <div className='@container'>
      <div className='flex flex-col gap-4 rounded-xl border border-border/60 bg-card px-4 py-3 @[640px]:flex-row @[640px]:items-center @[640px]:gap-5'>
        <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
          <Skeleton className='h-4 w-36' />
          <Skeleton className='h-3.5 w-72 max-w-full' />
        </div>
        <span
          className='hidden h-10 w-px shrink-0 bg-border @[640px]:block'
          aria-hidden='true'
        />
        <div className='flex shrink-0 flex-wrap items-end gap-4'>
          <div className='flex w-full flex-col gap-1.5 @[480px]:w-56'>
            <Skeleton className='h-3.5 w-10' />
            <Skeleton className='h-8 w-full rounded-md' />
          </div>
          <div className='flex w-32 flex-col gap-1.5'>
            <Skeleton className='h-3.5 w-10' />
            <Skeleton className='h-8 w-full rounded-md' />
          </div>
        </div>
      </div>
    </div>
  )
}

export function AgentModelsSkeleton(props: {
  view: 'ai-providers' | 'defaults'
  hideHeader?: boolean
}) {
  if (props.view === 'defaults')
    return (
      <div
        className='flex flex-col gap-6'
        role='status'
        aria-label='Loading model defaults'
      >
        <div aria-hidden='true' className='flex flex-col gap-1.5'>
          <Skeleton className='h-6 w-24' />
          <Skeleton className='h-4 w-80 max-w-full' />
        </div>
        <div aria-hidden='true' className='flex flex-col gap-6'>
          {[0, 1, 2].map((item) => (
            <DefaultModelRowSkeleton key={item} />
          ))}
        </div>
      </div>
    )

  return (
    <div className='flex flex-col gap-6' role='status' aria-label='Loading AI providers'>
      {!props.hideHeader ? (
        <div
          aria-hidden='true'
          className='flex flex-wrap items-center justify-between gap-4'
        >
          <div className='flex flex-col gap-1.5'>
            <Skeleton className='h-6 w-32' />
            <Skeleton className='h-4 w-72 max-w-full' />
          </div>
          <Skeleton className='h-8 w-28 rounded-md' />
        </div>
      ) : null}
      <div aria-hidden='true' className='flex flex-col gap-4'>
        <div className='flex items-center gap-1.5'>
          {[0, 1, 2].map((item) => (
            <Skeleton key={item} className='h-8 w-24 rounded-md' />
          ))}
        </div>
        <Card className='gap-0 overflow-hidden py-0'>
          <div className='flex flex-col gap-3 px-5 py-4'>
            <div className='flex flex-wrap items-center justify-between gap-3'>
              <div className='flex items-center gap-2.5'>
                <Skeleton className='size-5 rounded-full' />
                <Skeleton className='h-5 w-24' />
                <Skeleton className='h-3.5 w-16' />
                <Skeleton className='h-5 w-20 rounded-full' />
              </div>
              <Skeleton className='h-8 w-20 rounded-md' />
            </div>
          </div>
          <div className='px-5 pt-0 pb-5'>
            <div className='flex flex-col gap-4'>
              <div className='rounded-xl bg-secondary/50 px-4 py-3.5'>
                <Skeleton className='h-3.5 w-32' />
                <div className='mt-2.5 flex flex-wrap items-end gap-4'>
                  <div className='flex flex-col gap-1.5'>
                    <Skeleton className='h-3.5 w-20' />
                    <Skeleton className='h-8 w-52 rounded-md' />
                  </div>
                  <div className='flex flex-col gap-1.5'>
                    <Skeleton className='h-3.5 w-12' />
                    <Skeleton className='h-8 w-32 rounded-md' />
                  </div>
                </div>
              </div>
              <div className='flex flex-col gap-2.5'>
                <div className='flex items-center justify-between gap-3'>
                  <Skeleton className='h-4 w-16' />
                  <Skeleton className='h-8 w-24 rounded-md' />
                </div>
                <div className='flex flex-col divide-y divide-border/50 rounded-xl bg-secondary/30 px-4'>
                  {[0, 1, 2].map((item) => (
                    <div
                      key={item}
                      className='flex items-center justify-between gap-4 py-3'
                    >
                      <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
                        <Skeleton className='h-4 w-40' />
                        <Skeleton className='h-3 w-64 max-w-full' />
                      </div>
                      <Skeleton className='size-7 shrink-0 rounded-md' />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  )
}
