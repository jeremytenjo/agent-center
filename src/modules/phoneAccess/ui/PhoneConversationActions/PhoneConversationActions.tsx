import { Check } from 'lucide-react'

import { PinStateIcon } from '../../../../components/ui/PinStateIcon'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../../../components/ui/dialog'

const actionClass =
  'flex min-h-12 w-full touch-manipulation items-center gap-3 rounded-xl px-4 text-left text-[15px] font-medium transition-colors active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

/**
 * The action sheet a long press on a conversation row opens: pin or unpin, and
 * settle for people who do not know the swipe.
 */
export function PhoneConversationActions(props: {
  conversation: { id: string; title: string; pinned: boolean } | null
  onClose: () => void
  onTogglePin: (id: string, pinned: boolean) => void
  onSettle: (id: string, title: string) => void
}) {
  const target = props.conversation
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && props.onClose()}>
      <DialogContent
        showCloseButton={false}
        className='top-auto bottom-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] max-w-[calc(100%-1.5rem)] translate-y-0 gap-1 p-2 data-open:slide-in-from-bottom-4 data-open:zoom-in-100 sm:max-w-sm'
      >
        <DialogTitle className='truncate px-4 pt-2 pb-1 text-xs font-medium text-muted-foreground'>
          {target?.title ?? 'Conversation'}
        </DialogTitle>
        <DialogDescription className='sr-only'>Conversation actions</DialogDescription>
        {target ? (
          <>
            <button
              type='button'
              className={actionClass}
              onClick={() => {
                props.onTogglePin(target.id, !target.pinned)
                props.onClose()
              }}
            >
              <PinStateIcon
                pinned={target.pinned}
                className='size-4 text-muted-foreground'
              />
              {target.pinned ? 'Unpin' : 'Pin'}
            </button>
            <button
              type='button'
              className={actionClass}
              onClick={() => {
                props.onSettle(target.id, target.title)
                props.onClose()
              }}
            >
              <Check aria-hidden='true' className='size-4 text-muted-foreground' />
              Settle
            </button>
            <div className='mt-1 border-t border-border/60 pt-1'>
              <button
                type='button'
                className={`${actionClass} justify-center text-muted-foreground`}
                onClick={props.onClose}
              >
                Cancel
              </button>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
