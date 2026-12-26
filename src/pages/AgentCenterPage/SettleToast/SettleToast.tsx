import { createPortal } from 'react-dom'
import { SwipeableToast } from '../../../components/ui/SwipeableToast/SwipeableToast'
import { Button } from '../../../components/ui/button'
import { usePhoneLayout } from '../../../utils/host/host/usePhoneLayout'
import { cn } from 'cn'
import { type ListedFeature } from '../agentCenterTypes'

export type SettleTarget =
  | { kind: 'conversation'; conversationId: string; title: string }
  | { kind: 'agent'; feature: ListedFeature; agentId: string; title: string }

/** A settle or un-settle of one conversation or feature agent. */
export type SettleRequest = {
  target: SettleTarget
  settled: boolean
  onSettled?: () => void
  /** The item is working; settling it asks for confirmation first. */
  running?: boolean
  /** The person confirmed settling a running item. */
  confirmed?: boolean
}

export function settleKey(props: { target: SettleTarget }): string {
  return props.target.kind === 'conversation'
    ? `conversation:${props.target.conversationId}`
    : `agent:${props.target.feature.id}:${props.target.agentId}`
}

export function SettleToast(props: {
  title: string
  onUndo: () => void
  onDismiss: () => void
}) {
  // On a phone the toast sits above the tab bar, centered.
  const phone = usePhoneLayout()
  if (typeof document === 'undefined') return null
  return createPortal(
    <div
      className={cn(
        'pointer-events-none fixed right-4 z-[60] flex',
        phone
          ? 'bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] left-4 justify-center'
          : 'bottom-4 justify-end',
      )}
    >
      <SwipeableToast onDismiss={props.onDismiss} className='flex items-center gap-3'>
        <span className='min-w-0 truncate'>“{props.title}” settled</span>
        <Button
          type='button'
          size='xs'
          variant='ghost'
          className='shrink-0'
          onClick={props.onUndo}
        >
          Undo
        </Button>
      </SwipeableToast>
    </div>,
    document.body,
  )
}
