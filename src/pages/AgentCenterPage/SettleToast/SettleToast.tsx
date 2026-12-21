import { createPortal } from 'react-dom'
import { Button } from '../../../components/ui/button'
import { usePhoneLayout } from '../../../lib/host/usePhoneLayout'
import { cn } from '../../../lib/utils'
import { type ListedFeature } from '../agentCenterTypes'

export type SettleTarget =
  | { kind: 'conversation'; conversationId: string; title: string }
  | { kind: 'agent'; feature: ListedFeature; agentId: string; title: string }

export function settleKey(props: { target: SettleTarget }): string {
  return props.target.kind === 'conversation'
    ? `conversation:${props.target.conversationId}`
    : `agent:${props.target.feature.id}:${props.target.agentId}`
}

export function SettleToast(props: { title: string; onUndo: () => void }) {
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
      <div
        role='status'
        aria-live='polite'
        className='pointer-events-auto flex max-w-[min(440px,calc(100vw-32px))] items-center gap-3 rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg'
      >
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
      </div>
    </div>,
    document.body,
  )
}
