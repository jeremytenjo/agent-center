import { useState } from 'react'

import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * Confirms deleting a Scheduled job: its tracked folder is removed and the
 * removal committed, so it never runs again. The conversation stays.
 */
export function DeleteScheduledJobDialog(props: {
  agentId: string | null
  open: boolean
  onClose: () => void
  onConfirm: () => Promise<void>
}) {
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = () => {
    if (deleting) return
    setError(null)
    props.onClose()
  }
  const confirm = async () => {
    setDeleting(true)
    setError(null)
    try {
      await props.onConfirm()
      props.onClose()
    } catch (caught) {
      setError(messageOf(caught))
    } finally {
      setDeleting(false)
    }
  }
  return (
    <Dialog open={props.open} onOpenChange={(open) => (open ? undefined : close())}>
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>Delete scheduled job?</DialogTitle>
          <DialogDescription className='text-pretty'>
            Delete the scheduled job “{props.agentId ?? 'this job'}” so it never runs
            again? Its folder is removed and the removal committed. This conversation and
            past runs stay.
          </DialogDescription>
        </DialogHeader>
        {error ? <ErrorMessage message={error} /> : null}
        <DialogFooter>
          <Button type='button' variant='outline' disabled={deleting} onClick={close}>
            Cancel
          </Button>
          <Button
            type='button'
            variant='destructive'
            disabled={deleting}
            onClick={() => void confirm()}
          >
            {deleting ? 'Deleting…' : 'Delete scheduled job'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
