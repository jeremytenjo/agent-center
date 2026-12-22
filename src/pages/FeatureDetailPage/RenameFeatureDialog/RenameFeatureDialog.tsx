import { useEffect, useState } from 'react'

import { Alert, AlertDescription, AlertTitle } from '../../../components/ui/alert'
import { Button } from '../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog'
import { Field, FieldDescription, FieldLabel } from '../../../components/ui/field'
import { Input } from '../../../components/ui/input'
import { apiPost } from '@agent-center/utils/api/api/api'

export type RenameFeatureDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  featureId: string
  currentTitle: string
  onRenamed: () => void
}

/** Renames a feature; the new title changes the plan version and stales its approval. */
export function RenameFeatureDialog(props: RenameFeatureDialogProps) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!props.open) return
    setValue(props.currentTitle)
    setError(null)
  }, [props.open])

  const save = (): void => {
    const title = value.trim()
    setBusy(true)
    setError(null)
    void apiPost({
      path: `/api/features/${encodeURIComponent(props.featureId)}/title`,
      body: { title },
    })
      .then(() => {
        props.onOpenChange(false)
        props.onRenamed()
      })
      .catch((cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
      })
      .finally(() => setBusy(false))
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        props.onOpenChange(open)
        if (!open) setError(null)
      }}
    >
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>Rename feature</DialogTitle>
          <DialogDescription>
            The name is stored in the feature definition. Renaming changes the plan
            version, so any current approval becomes stale and must be renewed.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor='rename-feature-title'>Feature name</FieldLabel>
          <Input
            id='rename-feature-title'
            value={value}
            onChange={(event) => setValue(event.target.value)}
            maxLength={160}
            autoFocus
            disabled={busy}
          />
          <FieldDescription>
            Use the name the plan now describes, not the provisional name from the brief.
          </FieldDescription>
        </Field>
        {error ? (
          <Alert variant='destructive'>
            <AlertTitle>Rename failed</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button
            type='button'
            variant='ghost'
            disabled={busy}
            onClick={() => props.onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type='button'
            disabled={busy || !value.trim() || value.trim() === props.currentTitle}
            onClick={save}
          >
            {busy ? 'Saving…' : 'Save name'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
