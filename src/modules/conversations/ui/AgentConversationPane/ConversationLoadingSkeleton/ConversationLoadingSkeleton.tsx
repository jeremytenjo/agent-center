import { Skeleton } from '../../../../../components/ui/skeleton'

export function ConversationLoadingSkeleton() {
  return (
    <div
      className='flex min-h-0 flex-1 flex-col gap-3'
      role='status'
      aria-label='Loading conversation'
    >
      <div className='flex min-h-0 flex-1 flex-col gap-4 px-1 py-2'>
        <div className='flex justify-end'>
          <Skeleton className='h-12 w-2/3 rounded-2xl' />
        </div>
        <div className='flex flex-col gap-2'>
          <Skeleton className='h-4 w-5/6' />
          <Skeleton className='h-4 w-3/4' />
          <Skeleton className='h-4 w-1/2' />
        </div>
        <div className='flex justify-end'>
          <Skeleton className='h-10 w-1/2 rounded-2xl' />
        </div>
        <div className='flex flex-col gap-2'>
          <Skeleton className='h-4 w-4/5' />
          <Skeleton className='h-4 w-2/3' />
        </div>
      </div>
      <Skeleton className='h-24 w-full shrink-0 rounded-xl' />
    </div>
  )
}
