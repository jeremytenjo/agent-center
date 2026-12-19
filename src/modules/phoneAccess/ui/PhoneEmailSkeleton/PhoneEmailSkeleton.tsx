import { Skeleton } from '../../../../components/ui/skeleton'

// Varied widths so the placeholder reads as a list of different emails.
const rowWidths = [
  { sender: 'w-28', subject: 'w-4/5', snippet: 'w-11/12' },
  { sender: 'w-36', subject: 'w-3/5', snippet: 'w-4/5' },
  { sender: 'w-24', subject: 'w-2/3', snippet: 'w-10/12' },
  { sender: 'w-32', subject: 'w-1/2', snippet: 'w-3/4' },
  { sender: 'w-20', subject: 'w-3/4', snippet: 'w-5/6' },
  { sender: 'w-28', subject: 'w-2/5', snippet: 'w-2/3' },
]

/** Placeholder inbox rows with the same card, line layout and height as the real rows. */
export function PhoneEmailInboxSkeleton(props: { rows?: number }) {
  return (
    <div role='status' aria-label='Loading conversations' className='flex flex-col gap-2'>
      {rowWidths.slice(0, props.rows ?? rowWidths.length).map((width, index) => (
        <div
          key={index}
          aria-hidden='true'
          className='flex min-h-20 items-center gap-3 rounded-xl border bg-card px-3.5 py-3'
        >
          <div className='flex shrink-0 items-center gap-1.5'>
            <span className='size-2 shrink-0' />
            <Skeleton className='size-10 shrink-0 rounded-full' />
          </div>
          <div className='flex min-w-0 flex-1 flex-col gap-2'>
            <div className='flex items-center gap-2'>
              <Skeleton className={`h-3.5 ${width.sender}`} />
              <span className='flex-1' />
              <Skeleton className='h-3 w-10' />
            </div>
            <Skeleton className={`h-3.5 ${width.subject}`} />
            <Skeleton className={`h-3 ${width.snippet} opacity-70`} />
          </div>
          <Skeleton className='size-4 shrink-0 rounded-sm opacity-50' />
        </div>
      ))}
    </div>
  )
}

/** Placeholder for an open email thread: the subject, collapsed earlier messages and the latest one open. */
export function PhoneEmailThreadSkeleton() {
  return (
    <div role='status' aria-label='Loading conversation' className='flex flex-col gap-3'>
      <div aria-hidden='true' className='flex flex-col gap-2 px-1'>
        <Skeleton className='h-5 w-4/5' />
        <Skeleton className='h-5 w-1/2' />
      </div>
      <div
        aria-hidden='true'
        className='flex min-h-14 items-center gap-3 rounded-xl border bg-card px-4 py-3'
      >
        <div className='flex min-w-0 flex-1 flex-col gap-2'>
          <div className='flex items-center justify-between gap-2'>
            <Skeleton className='h-3.5 w-28' />
            <Skeleton className='h-3 w-12' />
          </div>
          <Skeleton className='h-3 w-3/4 opacity-70' />
        </div>
      </div>
      <div aria-hidden='true' className='flex flex-col rounded-xl border bg-card'>
        <div className='flex flex-col gap-2 px-4 py-3'>
          <div className='flex items-center justify-between gap-2'>
            <Skeleton className='h-3.5 w-32' />
            <Skeleton className='h-3 w-12' />
          </div>
          <Skeleton className='h-3 w-1/2 opacity-70' />
        </div>
        <div className='flex flex-col gap-2.5 border-t border-border/60 px-4 py-4'>
          <Skeleton className='h-3.5 w-full' />
          <Skeleton className='h-3.5 w-11/12' />
          <Skeleton className='h-3.5 w-full' />
          <Skeleton className='h-3.5 w-2/3' />
          <div className='h-2' />
          <Skeleton className='h-3.5 w-full' />
          <Skeleton className='h-3.5 w-4/5' />
          <Skeleton className='h-3.5 w-1/3' />
          <div className='flex gap-1.5 pt-2'>
            <Skeleton className='h-9 w-32 rounded-full' />
          </div>
        </div>
      </div>
    </div>
  )
}
