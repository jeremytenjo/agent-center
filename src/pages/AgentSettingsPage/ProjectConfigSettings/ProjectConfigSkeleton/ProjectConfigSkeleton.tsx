import { Card, CardContent, CardHeader } from '../../../../components/ui/card'
import { Skeleton } from '../../../../components/ui/skeleton'

/** The structural placeholder shown while the project configuration loads. */
export function ProjectConfigSkeleton() {
  return (
    <div
      className='flex flex-col gap-4 pb-28'
      role='status'
      aria-label='Loading settings'
    >
      <Card>
        <CardHeader>
          <Skeleton className='h-5 w-28' />
          <Skeleton className='h-4 w-72 max-w-full' />
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          <div className='flex items-center gap-4'>
            <Skeleton className='size-14 shrink-0 rounded-xl' />
            <div className='flex flex-1 flex-col gap-2'>
              <Skeleton className='h-4 w-24' />
              <Skeleton className='h-9 w-full rounded-md' />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <Skeleton className='h-5 w-20' />
          <Skeleton className='h-4 w-96 max-w-full' />
        </CardHeader>
        <CardContent className='flex flex-col gap-4'>
          {[0, 1].map((item) => (
            <div key={item} className='flex flex-col gap-2'>
              <Skeleton className='h-4 w-24' />
              <Skeleton className='h-9 w-full rounded-md' />
            </div>
          ))}
          <div className='flex flex-col gap-2'>
            <Skeleton className='h-4 w-16' />
            <Skeleton className='h-28 w-full rounded-md' />
          </div>
          {[0, 1, 2].map((item) => (
            <div key={item} className='flex flex-col gap-2'>
              <Skeleton className='h-4 w-28' />
              <Skeleton className='h-9 w-full rounded-md' />
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <Skeleton className='h-5 w-24' />
          <Skeleton className='h-4 w-72 max-w-full' />
        </CardHeader>
        <CardContent className='flex flex-col gap-2'>
          <Skeleton className='h-4 w-16' />
          <Skeleton className='h-9 w-full rounded-md' />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <Skeleton className='h-5 w-28' />
          <Skeleton className='h-4 w-72 max-w-full' />
        </CardHeader>
        <CardContent className='flex flex-col gap-2'>
          <Skeleton className='h-4 w-28' />
          <Skeleton className='h-9 w-full rounded-md sm:w-96' />
        </CardContent>
      </Card>
    </div>
  )
}
