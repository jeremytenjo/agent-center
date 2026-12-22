import { ArrowDownIcon, ArrowUpIcon, GitBranchIcon } from 'lucide-react'

export function BranchLabel(props: {
  branch: string
  upstream: string | null
  ahead: number
  behind: number
}) {
  const branch = props.branch || 'HEAD'
  return (
    <span
      className='flex min-h-7 min-w-0 items-center gap-1 rounded-md bg-muted/50 px-2 text-xs text-muted-foreground'
      title={props.upstream ? `${branch} → ${props.upstream}` : branch}
    >
      <GitBranchIcon aria-hidden='true' className='size-3 shrink-0' />
      <span className='min-w-0 break-all text-left font-medium text-foreground'>
        {branch}
      </span>
      {props.upstream ? (
        <>
          <span aria-hidden='true'>→</span>
          <span className='min-w-0 break-all text-left'>{props.upstream}</span>
          {props.ahead > 0 ? (
            <span className='flex items-center gap-0.5'>
              <ArrowUpIcon className='size-3' />
              {props.ahead}
            </span>
          ) : null}
          {props.behind > 0 ? (
            <span className='flex items-center gap-0.5'>
              <ArrowDownIcon className='size-3' />
              {props.behind}
            </span>
          ) : null}
        </>
      ) : null}
    </span>
  )
}
