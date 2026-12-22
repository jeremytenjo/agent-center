import { useCallback, useState, type ReactNode, type RefObject } from 'react'
import { ArrowDownIcon, Loader2Icon } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'

import {
  PULL_TRIGGER_PX,
  usePullToRefresh,
} from '@agent-center/utils/lib/usePullToRefresh/usePullToRefresh'
import { cn } from 'cn'
import { phoneScrollUnder } from '@agent-center/components/PhoneLayout/phoneInsets'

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
  /** Runs under the phone header and navigation bar (`phoneScrollUnder`). */
  phoneScrollUnder?: boolean
  children: ReactNode
}) {
  const [element, setElement] = useState<HTMLDivElement | null>(null)
  const { scrollRef } = props
  const scrollUnder = phoneScrollUnder(Boolean(props.phoneScrollUnder))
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
  const reducedMotion = useReducedMotion()

  return (
    <div
      ref={attach}
      {...scrollUnder}
      className={cn(props.className, scrollUnder.className)}
    >
      {props.enabled ? (
        <>
          <motion.div
            aria-hidden='true'
            data-testid='pull-to-refresh-indicator'
            initial={false}
            animate={{ height: pull }}
            transition={{
              duration: dragging || reducedMotion ? 0 : 0.2,
              ease: 'easeOut',
            }}
            className='flex items-center justify-center overflow-hidden text-muted-foreground'
          >
            <span
              style={{ opacity: refreshing ? 1 : progress }}
              className='flex size-8 items-center justify-center rounded-full bg-muted'
            >
              {refreshing ? (
                <Loader2Icon className='size-4 motion-safe:animate-spin' />
              ) : (
                <motion.span
                  initial={false}
                  animate={{ rotate: armed ? 180 : 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.15 }}
                >
                  <ArrowDownIcon className={cn('size-4', armed && 'text-foreground')} />
                </motion.span>
              )}
            </span>
          </motion.div>
          <span role='status' className='sr-only'>
            {refreshing ? (props.label ?? 'Refreshing') : ''}
          </span>
        </>
      ) : null}
      {props.children}
    </div>
  )
}
