import { useCallback, useState, type ReactNode, type RefObject } from 'react'
import { ArrowDownIcon, Loader2Icon } from 'lucide-react'

import {
  PULL_TRIGGER_PX,
  usePullToRefresh,
} from '../../hooks/usePullToRefresh/usePullToRefresh'
import { cn } from '../../lib/utils'

/**
 * A scroll container that refreshes its list when pulled down from the top on
 * a touch screen. Shared by mobile lists; pass `enabled={false}` (the desktop)
 * to get a plain scroll container. Give it the list's scroll classes, and a
 * `scrollRef` when the list also needs the container (for paging).
 */
export function PullToRefresh(props: {
  onRefresh: () => unknown
  enabled: boolean
  /** Announced while the refresh runs. */
  label?: string
  scrollRef?: RefObject<HTMLDivElement | null>
  className?: string
  children: ReactNode
}) {
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const { scrollRef } = props
  const attach = useCallback(
    (node: HTMLDivElement | null) => {
      setElement(node)
      if (scrollRef) scrollRef.current = node
    },
    [scrollRef],
  )
  const { pull, dragging, armed, refreshing } = usePullToRefresh({
    element,
    onRefresh: props.onRefresh,
    enabled: props.enabled,
  })
  const progress = Math.min(1, pull / PULL_TRIGGER_PX)

  return (
    <div ref={attach} className={props.className}>
      {props.enabled ? (
        <>
          <div
            aria-hidden='true'
            data-testid='pull-to-refresh-indicator'
            style={{ height: pull }}
            className={cn(
              'flex items-center justify-center overflow-hidden text-muted-foreground',
              !dragging && 'motion-safe:transition-[height] motion-safe:duration-200',
            )}
          >
            <span
              style={{ opacity: refreshing ? 1 : progress }}
              className='flex size-8 items-center justify-center rounded-full bg-muted'
            >
              {refreshing ? (
                <Loader2Icon className='size-4 motion-safe:animate-spin' />
              ) : (
                <ArrowDownIcon
                  className={cn(
                    'size-4 motion-safe:transition-transform',
                    armed && 'rotate-180 text-foreground',
                  )}
                />
              )}
            </span>
          </div>
          <span role='status' className='sr-only'>
            {refreshing ? (props.label ?? 'Refreshing') : ''}
          </span>
        </>
      ) : null}
      {props.children}
    </div>
  )
}
