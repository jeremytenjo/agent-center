import { Card, CardContent, CardHeader } from '../../../components/ui/card'
import { Skeleton } from '../../../components/ui/skeleton'
import { type FeatureTab } from '../../../hooks/useHashRoute'

export function TabLoadingSkeleton(props: { tab: FeatureTab }) {
  const rows = props.tab === 'architecture' || props.tab === 'tasks'
  return (
    <div
      role='status'
      aria-label={`Loading ${props.tab} tab`}
      className='flex flex-col gap-4'
    >
      <span className='sr-only'>Loading {props.tab} tab…</span>
      <div aria-hidden='true' className='flex flex-wrap gap-2'>
        {[0, 1, 2, 3].map((item) => (
          <Skeleton key={item} className='h-5 w-24' />
        ))}
      </div>
      <Card aria-hidden='true'>
        <CardHeader>
          <Skeleton className='h-4 w-40' />
        </CardHeader>
        <CardContent className='flex flex-col gap-3'>
          {rows ? (
            [0, 1, 2, 3, 4, 5].map((item) => (
              <div
                key={item}
                className='flex items-center gap-4 border-b border-border py-2'
              >
                <Skeleton className='h-4 min-w-0 flex-1' />
                <Skeleton className='h-4 w-20' />
                <Skeleton className='h-4 w-24' />
              </div>
            ))
          ) : (
            <Skeleton className='h-80 w-full' />
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export function FeatureDetailSkeleton(props: { tab: FeatureTab }) {
  return (
    <div role='status' aria-label='Loading feature' className='flex flex-col gap-6 pb-24'>
      <span className='sr-only'>Loading feature…</span>
      <div aria-hidden='true' className='flex flex-col gap-3'>
        <Skeleton className='h-3 w-44' />
        <Skeleton className='h-9 w-72 max-w-full' />
        <Skeleton className='h-4 w-full max-w-xl' />
      </div>
      <div
        aria-hidden='true'
        className='flex gap-2 overflow-hidden rounded-xl bg-muted p-2'
      >
        {[0, 1, 2, 3, 4, 5, 6, 7].map((item) => (
          <Skeleton key={item} className='h-12 min-w-24 flex-1' />
        ))}
      </div>
      <TabLoadingSkeleton tab={props.tab} />
    </div>
  )
}
