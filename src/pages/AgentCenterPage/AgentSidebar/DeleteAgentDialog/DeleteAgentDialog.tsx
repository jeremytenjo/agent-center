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
import type { AgentSidebarModel } from '../useAgentSidebarModel/useAgentSidebarModel'

export function DeleteAgentDialog({ model }: { model: AgentSidebarModel }) {
  const {
    pendingDelete,
    deletingAgent,
    setPendingDelete,
    deleteError,
    deleteCompletedAgent,
  } = model
  return (
    <Dialog
      open={Boolean(pendingDelete)}
      onOpenChange={(open) => {
        if (!open && !deletingAgent) setPendingDelete(null)
      }}
    >
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>Delete settled agent?</DialogTitle>
          <DialogDescription>
            Delete “{pendingDelete?.name}” and its conversation? This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        {deleteError ? <ErrorMessage message={deleteError} /> : null}
        <DialogFooter>
          <Button
            type='button'
            variant='outline'
            disabled={deletingAgent}
            onClick={() => setPendingDelete(null)}
          >
            Cancel
          </Button>
          <Button
            type='button'
            variant='destructive'
            disabled={deletingAgent}
            onClick={() => void deleteCompletedAgent()}
          >
            {deletingAgent ? 'Deleting…' : 'Delete agent'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
