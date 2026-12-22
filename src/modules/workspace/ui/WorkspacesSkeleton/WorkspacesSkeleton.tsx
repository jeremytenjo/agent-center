import { Skeleton } from '@agent-center/components/ui/skeleton'
import { TableCell, TableRow } from '@agent-center/components/ui/table'

/**
 * Loading shape for the Workspaces table. It mirrors the real columns so the
 * page does not jump when the workspace and feature queries settle.
 */
export function WorkspacesSkeletonRows(props: { rows?: number }) {
  return (
    <>
      {Array.from({ length: props.rows ?? 5 }, (_value, index) => (
        <TableRow key={index} aria-hidden='true'>
          <TableCell>
            <Skeleton className='h-4 w-40' />
          </TableCell>
          <TableCell>
            <Skeleton className='h-4 w-52' />
          </TableCell>
          <TableCell>
            <Skeleton className='h-4 w-56' />
          </TableCell>
          <TableCell>
            <Skeleton className='h-5 w-16 rounded-full' />
          </TableCell>
          <TableCell>
            <Skeleton className='ml-auto size-8 rounded-md' />
          </TableCell>
        </TableRow>
      ))}
    </>
  )
}
