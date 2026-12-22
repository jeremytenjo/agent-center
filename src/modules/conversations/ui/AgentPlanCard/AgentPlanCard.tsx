import { useEffect, useState, type ReactNode } from 'react'
import {
  ChevronDownIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDotIcon,
  CircleIcon,
} from 'lucide-react'

import { Card } from '@agent-center/components/ui/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@agent-center/components/ui/collapsible'
import { cn } from 'cn'

export type AgentPlanCardItem = {
  id: string
  text: string
  status: 'pending' | 'in_progress' | 'completed' | 'attention'
  /** Optional trailing detail, such as a feature task's status badge. */
  trailing?: ReactNode
}

const STATUS_LABEL: Record<AgentPlanCardItem['status'], string> = {
  pending: 'Pending',
  in_progress: 'In progress',
  completed: 'Done',
  attention: 'Needs attention',
}

function PlanStatusIcon(props: { status: AgentPlanCardItem['status'] }) {
  const className = 'size-4 shrink-0'
  if (props.status === 'completed')
    return (
      <CircleCheckIcon
        aria-hidden='true'
        className={cn(className, 'text-muted-foreground')}
      />
    )
  if (props.status === 'in_progress')
    return (
      <CircleDotIcon
        aria-hidden='true'
        className={cn(className, 'text-info motion-safe:animate-pulse')}
      />
    )
  if (props.status === 'attention')
    return (
      <CircleAlertIcon aria-hidden='true' className={cn(className, 'text-warning')} />
    )
  return (
    <CircleIcon
      aria-hidden='true'
      className={cn(className, 'text-muted-foreground/70')}
    />
  )
}

/**
 * A checklist pinned to the end of the current turn. It is open while the agent
 * works and collapses to its done count once the turn ends.
 */
export function AgentPlanCard(props: {
  title: string
  items: AgentPlanCardItem[]
  working: boolean
}) {
  const [open, setOpen] = useState(props.working)
  useEffect(() => {
    setOpen(props.working)
  }, [props.working])
  if (props.items.length === 0) return null
  const done = props.items.filter((item) => item.status === 'completed').length
  return (
    <Collapsible open={open} onOpenChange={setOpen} asChild>
      <Card size='sm' className='gap-0 py-0'>
        <CollapsibleTrigger className='flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40'>
          <span className='font-medium text-foreground'>{props.title}</span>
          <span className='tabular-nums'>
            {done}/{props.items.length} done
          </span>
          <ChevronDownIcon
            aria-hidden='true'
            className={cn(
              'ml-auto size-3.5 shrink-0 motion-safe:transition-transform',
              open && 'rotate-180',
            )}
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className='flex flex-col gap-2 border-t border-border/60 px-3 py-2.5'>
            {props.items.map((item) => (
              <li key={item.id} className='flex items-center gap-2.5 text-sm'>
                <PlanStatusIcon status={item.status} />
                <span className='sr-only'>{STATUS_LABEL[item.status]}:</span>
                <span
                  className={cn(
                    'min-w-0 flex-1 text-pretty',
                    item.status === 'completed'
                      ? 'text-muted-foreground/60'
                      : item.status === 'in_progress'
                        ? 'text-foreground'
                        : 'text-muted-foreground',
                  )}
                >
                  {item.text}
                </span>
                {item.trailing ? <span className='shrink-0'>{item.trailing}</span> : null}
              </li>
            ))}
          </ul>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  )
}
