import { Button } from '../../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../components/ui/dialog'
import { StudioError, StudioText } from '../StudioControls'
import type { DevelopmentContextState } from '../useDevelopmentContext/useDevelopmentContext'

/** Creates a development context from a feature, conversation or revision. */
export function CreateContextDialog(props: {
  contextState: DevelopmentContextState
  featureId?: string
}) {
  const {
    createOpen,
    setCreateOpen,
    title,
    setTitle,
    busy,
    error,
    targetProject,
    create,
  } = props.contextState
  return (
    <Dialog
      open={createOpen}
      onOpenChange={(open) => {
        if (!busy) setCreateOpen(open)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New development context</DialogTitle>
          <DialogDescription>
            {props.featureId ?? 'Project-owned context'}
          </DialogDescription>
        </DialogHeader>
        <form
          className='flex flex-col gap-3'
          onSubmit={(event) => {
            event.preventDefault()
            create()
          }}
        >
          <StudioText label='Context title' value={title} onChange={setTitle} />
          <StudioError error={error} />
          <DialogFooter>
            <Button type='submit' disabled={busy || !targetProject}>
              Create context
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
