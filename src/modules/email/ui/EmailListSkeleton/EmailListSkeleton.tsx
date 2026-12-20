import { Skeleton } from '../../../../components/ui/skeleton'
import { cn } from '../../../../lib/utils'
import { useEmailShell } from '../emailData/emailData'

// Varied widths so the placeholder reads as a list of different emails.
const rowWidths = [
  { sender: 'w-28', subject: 'w-4/5', snippet: 'w-11/12' },
  { sender: 'w-36', subject: 'w-3/5', snippet: 'w-4/5' },
  { sender: 'w-24', subject: 'w-2/3', snippet: 'w-10/12' },
  { sender: 'w-32', subject: 'w-1/2', snippet: 'w-3/4' },
  { sender: 'w-20', subject: 'w-3/4', snippet: 'w-5/6' },
  { sender: 'w-28', subject: 'w-2/5', snippet: 'w-2/3' },
]

/** Placeholder rows with the same layout and height as the shell's real rows. */
export function EmailListSkeleton(props: { rows?: number }) {
  const { touch } = useEmailShell()
  return (
    <div
      role='status'
      aria-label='Loading conversations'
      className={cn('flex flex-col', touch ? 'gap-2 px-3 py-1.5' : 'gap-0.5 px-2')}
    >
      {rowWidths.slice(0, props.rows ?? rowWidths.length).map((width, index) => (
        <div
          key={index}
          aria-hidden='true'
          className={cn(
            'flex items-center',
            touch
              ? 'min-h-20 gap-3 rounded-xl border bg-card px-3.5 py-3'
              : 'gap-2.5 rounded-xl px-2.5 py-2.5',
          )}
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
          {touch ? <Skeleton className='size-4 shrink-0 rounded-sm opacity-50' /> : null}
        </div>
      ))}
    </div>
  )
}
