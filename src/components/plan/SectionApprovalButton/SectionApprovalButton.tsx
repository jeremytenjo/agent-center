import { useState } from 'react'
import { CheckIcon, Undo2Icon } from 'lucide-react'

import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'
import type { FeatureSection } from '../../../schemas/state.schema'
import { useReviewerIdentity } from '../../../utils/features/useReviewerIdentity/useReviewerIdentity'
import { apiPost } from '../../../utils/api/api/api'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '../../ui/alert-dialog'
import { Button } from '../../ui/button'
import { Badge } from '../../ui/Ui'

export function SectionApprovalButton(props: {
  detail: FeatureDetailView
  section: FeatureSection
  label: string
  onRefresh: () => void
  onApproved?: () => void
}) {
  const { reviewer } = useReviewerIdentity()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [revoking, setRevoking] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  // Approved while a sign-off covers the section's current content; only the
  // section's own sign-off can be undone here.
  const approval = props.detail.sectionStatus[props.section]
  const canUndo = approval?.source === 'section'

  const approve = async (): Promise<void> => {
    if (!reviewer.trim()) return
    setBusy(true)
    setError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(props.detail.summary.id)}/sections/${props.section}/approve`,
        body: { confirmHuman: true, approvedBy: reviewer },
      })
      props.onRefresh()
      props.onApproved?.()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (): Promise<void> => {
    setRevoking(true)
    setError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(props.detail.summary.id)}/sections/${props.section}/revoke`,
        body: { confirmHuman: true },
      })
      setConfirmOpen(false)
      props.onRefresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setRevoking(false)
    }
  }

  if (approval) {
    return (
      <div className='flex flex-col items-end gap-1'>
        <div className='flex items-center gap-2'>
          <Badge tone='good' className='h-7 px-2.5 text-sm'>
            <CheckIcon data-icon='inline-start' />
            {approval.actor === 'agent'
              ? `${props.label} approved by agent`
              : `${props.label} approved`}
          </Badge>
          {canUndo ? (
            <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
              <AlertDialogTrigger asChild>
                <Button
                  variant='outline'
                  size='icon-sm'
                  disabled={revoking}
                  aria-label={`Undo ${props.label.toLowerCase()} approval`}
                  title={`Undo ${props.label.toLowerCase()} approval`}
                >
                  <Undo2Icon />
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    Undo {props.label.toLowerCase()} approval?
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    This removes the approval for this section. The section will return to
                    approval pending, and the feature may return to draft.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                {error ? <p className='text-sm text-destructive'>{error}</p> : null}
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={revoking}>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    variant='destructive'
                    disabled={revoking}
                    onClick={(event) => {
                      event.preventDefault()
                      void revoke()
                    }}
                  >
                    {revoking ? 'Undoing…' : 'Undo approval'}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}
        </div>
        {error ? <span className='text-xs text-destructive'>{error}</span> : null}
      </div>
    )
  }

  return (
    <div className='flex flex-col items-end gap-1'>
      <Button
        variant='success'
        size='sm'
        disabled={busy || !reviewer.trim()}
        onClick={() => void approve()}
      >
        <CheckIcon data-icon='inline-start' />
        {busy ? 'Approving…' : `Approve ${props.label.toLowerCase()}`}
      </Button>
      {error ? <span className='text-xs text-destructive'>{error}</span> : null}
    </div>
  )
}
