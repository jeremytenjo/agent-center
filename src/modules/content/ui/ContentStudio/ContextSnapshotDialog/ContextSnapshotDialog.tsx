import { Button } from '../../../../../components/ui/button'
import { Textarea } from '../../../../../components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../components/ui/dialog'
import { StudioError } from '../StudioControls'
import type { DevelopmentContextState } from '../useDevelopmentContext/useDevelopmentContext'

/** A context snapshot or preview of what generation will read. */
export function ContextSnapshotDialog(props: { contextState: DevelopmentContextState }) {
  const { snapshot, setSnapshot, busy, error, setStatus, detail, run, send } =
    props.contextState
  return (
    <Dialog
      open={Boolean(snapshot)}
      onOpenChange={(open) => {
        if (!open && !busy) setSnapshot(undefined)
      }}
    >
      <DialogContent className='sm:max-w-3xl'>
        <DialogHeader>
          <DialogTitle>
            {snapshot?.mode === 'preview'
              ? 'Review snapshot Markdown'
              : 'Repository snapshot'}
          </DialogTitle>
          <DialogDescription>{snapshot?.data.path}</DialogDescription>
        </DialogHeader>
        {snapshot?.data.referencesDeletedSource ? (
          <StudioError error='This snapshot references a permanently deleted conversation. Review the tracked file and Git history to remove retained copies.' />
        ) : (
          <Textarea
            className='min-h-72 font-mono'
            aria-label='Exact snapshot Markdown'
            readOnly
            value={snapshot?.data.markdown ?? ''}
          />
        )}
        <StudioError error={error} />
        {snapshot?.mode === 'preview' && (
          <DialogFooter>
            <Button
              disabled={busy || !snapshot.data.digest}
              onClick={() =>
                void run(async () => {
                  await send(
                    { operation: 'persist', approvedDigest: snapshot.data.digest },
                    snapshot.target,
                  )
                  setSnapshot(undefined)
                  await detail.mutate()
                  setStatus('Reviewed snapshot persisted.')
                })
              }
            >
              Persist reviewed snapshot
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  )
}
