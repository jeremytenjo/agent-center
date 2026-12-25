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

/** Confirmation dialog shared by the project and Personal Assistant rails. */
export function DeleteConversationDialog(props: {
  open: boolean
  title?: string | null
  deleting?: boolean
  error?: string | null
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open && !props.deleting) props.onCancel()
      }}
    >
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>Delete conversation?</DialogTitle>
          <DialogDescription>
            Delete “{props.title ?? 'Untitled conversation'}” and its messages? This
            cannot be undone.
          </DialogDescription>
        </DialogHeader>
        {props.error ? <ErrorMessage message={props.error} /> : null}
        <DialogFooter>
          <Button
            type='button'
            variant='outline'
            disabled={props.deleting}
            onClick={props.onCancel}
          >
            Cancel
          </Button>
          <Button
            type='button'
            variant='destructive'
            disabled={props.deleting}
            onClick={props.onConfirm}
          >
            {props.deleting ? 'Deleting…' : 'Delete conversation'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
