import { Skeleton } from '../../../../../components/ui/skeleton'

export function WritingStudioListSkeleton(props: { kind: 'rows' | 'examples' }) {
  if (props.kind === 'examples') {
    return (
      <div className='flex flex-col gap-3' aria-label='Loading writing examples'>
        {[0, 1, 2].map((item) => (
          <div key={item} className='flex flex-wrap items-center gap-2 border-b pb-2'>
            <Skeleton className='h-7 w-40 rounded-md' />
            <Skeleton className='h-5 w-24 rounded-full' />
            <Skeleton className='h-3.5 w-28' />
            <Skeleton className='ml-auto h-7 w-24 rounded-md' />
          </div>
        ))}
      </div>
    )
  }
  return (
    <div className='flex flex-col gap-2' aria-label='Loading writing studio items'>
      {[0, 1, 2].map((item) => (
        <div key={item} className='flex items-center gap-2 py-1'>
          <Skeleton className='h-4 w-36' />
          <Skeleton className='h-5 w-16 rounded-full' />
          <Skeleton className='h-5 w-14 rounded-full' />
        </div>
      ))}
    </div>
  )
}
