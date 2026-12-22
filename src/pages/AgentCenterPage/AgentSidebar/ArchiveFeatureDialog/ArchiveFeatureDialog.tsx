import { useEffect, useState } from 'react'
import { Button } from '../../../../components/ui/button'
import { Textarea } from '../../../../components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { useReviewerIdentity } from '@agent-center/utils/features/useReviewerIdentity/useReviewerIdentity'
import { apiPost } from '@agent-center/utils/api/api/api'
import type { ListedFeature } from '../../agentCenterTypes'

/**
 * Archive a feature from the rail without merging it. Archiving is a recorded
 * human action: the server's `archiveFeature` core stores the person's Git
 * identity and the reason, settles the feature's agents, and makes it read-only.
 */
export function ArchiveFeatureDialog(props: {
  feature: ListedFeature | null
  onClose: () => void
  onArchived: () => Promise<unknown>
}) {
  const { reviewer } = useReviewerIdentity()
  const [reason, setReason] = useState('')
  const [archiving, setArchiving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const featureId = props.feature?.id
  useEffect(() => {
    setReason('')
    setError(null)
  }, [featureId])
  const archive = async (): Promise<void> => {
    if (!props.feature) return
    if (!reviewer) {
      setError('Set a git user.name or user.email so the archive has an author.')
      return
    }
    setArchiving(true)
    setError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(props.feature.id)}/archive`,
        body: { by: reviewer, reason: reason.trim() },
      })
      await props.onArchived()
      props.onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setArchiving(false)
    }
  }
  return (
    <Dialog
      open={Boolean(props.feature)}
      onOpenChange={(open) => {
        if (!open && !archiving) props.onClose()
      }}
    >
      <DialogContent className='sm:max-w-md'>
        <form
          className='flex flex-col gap-4'
          onSubmit={(event) => {
            event.preventDefault()
            void archive()
          }}
        >
          <DialogHeader>
            <DialogTitle>Archive feature</DialogTitle>
            <DialogDescription className='text-pretty'>
              “{props.feature?.title}” leaves the list, its agents are settled, and it
              becomes read-only. Nothing is merged. You can unarchive it later.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label='Reason'
            placeholder='Why are you archiving it?'
            autoFocus
            maxLength={500}
            value={reason}
            disabled={archiving}
            onChange={(event) => setReason(event.target.value)}
          />
          {error ? (
            <p role='alert' className='text-sm text-destructive'>
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type='button'
              variant='outline'
              disabled={archiving}
              onClick={props.onClose}
            >
              Cancel
            </Button>
            <Button type='submit' disabled={archiving || !reason.trim()}>
              {archiving ? 'Archiving…' : 'Archive'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
