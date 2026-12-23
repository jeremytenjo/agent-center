import { useState } from 'react'
import { Button } from '../../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../components/ui/dialog'
import { mutateEntry, type ContentReference } from '../studioApi'
import { StudioError, StudioText } from '../StudioControls'

/** Creates a post in the current project and opens it with its Content Agent conversation. */
export function CreatePostDialog(props: {
  /** The open request; undefined keeps the dialog closed. */
  creating: { featureId?: string; contextId?: string } | undefined
  projectId: string | undefined
  onClose: () => void
  onCreated: (reference: ContentReference) => Promise<void>
  onListChanged: () => void
}) {
  const [title, setTitle] = useState('')
  const [type, setType] = useState('article')
  const [createError, setCreateError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const create = async () => {
    const { creating, projectId } = props
    if (busy || !projectId || !title.trim() || !creating) return
    setBusy(true)
    setCreateError(undefined)
    try {
      const result = await mutateEntry({
        projectId,
        mutation: {
          action: 'create',
          category: 'posts',
          featureId: creating.featureId,
          fields: {
            title,
            type,
            ...(creating.contextId ? { contexts: [creating.contextId] } : {}),
          },
        },
      })
      if (result.entry) await props.onCreated({ projectId, id: result.entry.metadata.id })
      props.onClose()
      props.onListChanged()
    } catch (error) {
      setCreateError(error)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open={Boolean(props.creating)}
      onOpenChange={(open) => {
        if (!busy && !open) props.onClose()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create post</DialogTitle>
          <DialogDescription>
            {props.creating?.featureId
              ? 'Owner · ' + props.creating.featureId
              : 'Project-owned post'}
          </DialogDescription>
        </DialogHeader>
        <form
          className='flex flex-col gap-3'
          onSubmit={(event) => {
            event.preventDefault()
            void create()
          }}
        >
          <StudioText label='Title' value={title} onChange={setTitle} disabled={busy} />
          <StudioText
            label='Content type'
            value={type}
            onChange={setType}
            disabled={busy}
            placeholder='article'
          />
          <StudioError error={createError} />
          <DialogFooter>
            <Button
              type='submit'
              disabled={!title.trim() || !type.trim() || !props.projectId || busy}
            >
              Create post
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
