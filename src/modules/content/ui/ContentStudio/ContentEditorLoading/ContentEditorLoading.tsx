import { ArrowLeftIcon } from 'lucide-react'
import { Button } from '../../../../../components/ui/button'
import { Skeleton } from '../../../../../components/ui/skeleton'
import { StudioError } from '../StudioControls'

/** The post editor before its entry loads: a back button, the load error and a structural skeleton. */
export function ContentEditorLoading(props: {
  isLoading: boolean
  error: unknown
  onBack: () => void
}) {
  return (
    <div className='flex h-full min-h-0 flex-col'>
      <div className='flex items-center gap-2 border-b px-3 py-2'>
        <Button size='sm' variant='ghost' onClick={props.onBack}>
          <ArrowLeftIcon data-icon='inline-start' />
          Posts
        </Button>
        {props.isLoading && (
          <>
            <span className='text-muted-foreground' aria-hidden='true'>
              /
            </span>
            <Skeleton className='h-4 w-48 max-w-full' />
            <div className='ml-auto flex items-center gap-2'>
              <Skeleton className='h-7 w-20 rounded-md' />
              <Skeleton className='size-7 rounded-md' />
            </div>
          </>
        )}
      </div>
      {props.error ? (
        <div className='p-3'>
          <StudioError error={props.error} />
        </div>
      ) : null}
      {props.isLoading && (
        <div
          className='grid min-h-0 flex-1 overflow-auto @3xl:grid-cols-[minmax(0,1fr)_auto]'
          aria-label='Loading post'
        >
          <div className='flex min-h-96 min-w-0 flex-col gap-3 p-3 @3xl:min-h-0'>
            <div className='flex gap-2'>
              <Skeleton className='h-8 w-20 rounded-md' />
              <Skeleton className='h-8 w-24 rounded-md' />
            </div>
            <div className='flex min-h-64 flex-1 flex-col gap-2.5 rounded-lg border bg-card p-4'>
              <Skeleton className='h-6 w-2/5' />
              <Skeleton className='h-4 w-full' />
              <Skeleton className='h-4 w-11/12' />
              <Skeleton className='h-4 w-4/5' />
              <Skeleton className='mt-2 h-4 w-full' />
              <Skeleton className='h-4 w-3/4' />
            </div>
          </div>
          <aside className='flex min-w-0 flex-col gap-4 border-t p-3 @3xl:w-80 @3xl:border-t-0 @3xl:border-l'>
            <div className='flex flex-col gap-3'>
              <Skeleton className='h-4 w-24' />
              <div className='flex flex-col gap-1.5'>
                <Skeleton className='h-3.5 w-14' />
                <Skeleton className='h-8 w-full rounded-md' />
              </div>
              <div className='flex flex-col gap-1.5'>
                <Skeleton className='h-3.5 w-24' />
                <Skeleton className='h-8 w-full rounded-md' />
              </div>
              <div className='flex flex-col gap-1.5'>
                <Skeleton className='h-3.5 w-20' />
                <Skeleton className='h-20 w-full rounded-md' />
              </div>
            </div>
            <div className='border-t pt-3'>
              <Skeleton className='h-4 w-24' />
            </div>
            <div className='border-t pt-3'>
              <Skeleton className='h-4 w-16' />
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}
