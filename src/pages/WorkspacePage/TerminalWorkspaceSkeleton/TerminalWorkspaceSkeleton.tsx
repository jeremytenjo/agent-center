import { Skeleton } from '../../../components/ui/skeleton'

const lineWidths = [
  'w-48',
  'w-72 max-w-full',
  'w-56 max-w-full',
  'w-80 max-w-full',
  'w-40',
  'w-64 max-w-full',
]

/** The Terminal panel's placeholder while the workspaces load. */
export function TerminalWorkspaceSkeleton() {
  return (
    <div
      role='status'
      aria-label='Loading terminal workspace'
      className='flex size-full flex-col'
    >
      <div className='flex h-9 shrink-0 items-center gap-2 border-b border-border px-3'>
        <Skeleton className='h-5 w-24 rounded-md' />
        <Skeleton className='size-6 rounded-md' />
      </div>
      <div className='flex min-h-0 flex-1 flex-col gap-2 p-3'>
        {lineWidths.map((widthClass, index) => (
          <Skeleton key={index} className={`h-3.5 ${widthClass}`} />
        ))}
      </div>
    </div>
  )
}
