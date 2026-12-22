import { useState } from 'react'
import useSWR from 'swr'
import { Trash2Icon } from 'lucide-react'

import { ConfirmDialog } from '@agent-center/components/ui/ConfirmDialog/ConfirmDialog'
import { apiDelete, apiGet } from '@agent-center/utils/api/api/api'
import type { RemovalPreview } from '../featureDetailTypes/featureDetailTypes'
import { RemovalPreviewDetails } from './RemovalPreviewDetails/RemovalPreviewDetails'

export type RemoveFeatureDialogProps = {
  open: boolean
  featureId: string
  featureTitle: string
  /** Closing without removing, such as Cancel or Escape. */
  onCancel: () => void
  onRemoved: () => void
}

/** Confirms removing a feature after listing the branches and worktrees it deletes. */
export function RemoveFeatureDialog(props: RemoveFeatureDialogProps) {
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const preview = useSWR<RemovalPreview>(
    props.open
      ? `/api/features/${encodeURIComponent(props.featureId)}/removal-preview`
      : null,
    (path: string) => apiGet<RemovalPreview>({ path }),
    { revalidateOnMount: true, revalidateOnFocus: false },
  )

  const remove = async (): Promise<void> => {
    if (!preview.data) return
    setRemoving(true)
    setError(null)
    try {
      await apiDelete<{ removedFeatureId: string }>({
        path: `/api/features/${encodeURIComponent(props.featureId)}`,
        body: {
          confirm: true,
          featureId: props.featureId,
          revision: preview.data.revision,
        },
      })
      props.onRemoved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      void preview.mutate()
    } finally {
      setRemoving(false)
    }
  }

  return (
    <ConfirmDialog
      open={props.open}
      onOpenChange={(open) => {
        if (open) return
        setError(null)
        props.onCancel()
      }}
      media={<Trash2Icon />}
      destructive
      title={`Remove ${props.featureTitle}?`}
      description={
        <>
          This permanently deletes{' '}
          <span className='font-mono'>features/{props.featureId}</span>, its local state,
          the listed branches and worktrees, and all uncommitted work in those worktrees.
          Commits listed below exist on these branches but not on local main. They may
          become inaccessible after deletion.
        </>
      }
      confirmLabel={removing ? 'Removing…' : 'Remove feature'}
      busy={removing}
      confirmDisabled={
        preview.isLoading ||
        preview.isValidating ||
        Boolean(preview.error) ||
        !preview.data
      }
      keepOpenOnConfirm
      onConfirm={() => void remove()}
    >
      {preview.isLoading ? (
        <p role='status'>Checking branches and worktrees…</p>
      ) : preview.error ? (
        <p role='alert' className='text-sm text-destructive'>
          {preview.error instanceof Error ? preview.error.message : String(preview.error)}
        </p>
      ) : preview.data ? (
        <RemovalPreviewDetails preview={preview.data} />
      ) : null}
      {error ? (
        <p className='text-sm text-destructive' role='alert'>
          {error}
        </p>
      ) : null}
    </ConfirmDialog>
  )
}
