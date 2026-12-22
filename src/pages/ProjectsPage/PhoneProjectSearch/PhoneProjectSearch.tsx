import { useState, type ReactNode, type RefObject } from 'react'
import { SearchIcon } from 'lucide-react'

import { PhoneHeaderActions } from '@agent-center/app/shells/PhoneLayout/PhoneHeaderSlot'
import { Button } from '../../../components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '../../../components/ui/dialog'

/**
 * Project search on a phone, as in Email: a button beside the notifications
 * bell opens a full-screen sheet with the search field and the matching
 * projects. Cancel, or Escape in an empty field, clears the search and closes it.
 */
export function PhoneProjectSearch(props: {
  /** The search field, which the page renders so both share its keys. */
  field: ReactNode
  fieldRef: RefObject<HTMLInputElement | null>
  onClear: () => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const close = (): void => {
    props.onClear()
    setOpen(false)
  }
  return (
    <>
      <PhoneHeaderActions>
        <Button
          size='icon-lg'
          variant='ghost'
          aria-label='Search projects'
          onClick={() => setOpen(true)}
        >
          <SearchIcon className='size-5' />
        </Button>
      </PhoneHeaderActions>
      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
        <DialogContent
          showCloseButton={false}
          aria-describedby={undefined}
          // Escape from a result returns to the field; only Escape in the field closes.
          onEscapeKeyDown={(event) => {
            if (document.activeElement === props.fieldRef.current) return
            event.preventDefault()
            props.fieldRef.current?.focus()
          }}
          className='flex h-dvh w-screen max-w-none flex-col gap-0 rounded-none bg-background p-0 pt-[env(safe-area-inset-top,0px)] ring-0 sm:max-w-none'
        >
          <DialogTitle className='sr-only'>Search projects</DialogTitle>
          <div className='flex items-center gap-2 border-b border-border p-3'>
            {props.field}
            <Button variant='ghost' onClick={close}>
              Cancel
            </Button>
          </div>
          <div className='flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 pb-[max(env(safe-area-inset-bottom,0px),0.75rem)]'>
            {props.children}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
