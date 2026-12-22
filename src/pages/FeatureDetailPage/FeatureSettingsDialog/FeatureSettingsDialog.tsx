import { SettingsIcon, Trash2Icon } from 'lucide-react'

import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { Button } from '../../../components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../components/ui/dialog'
import { StatusBadge } from '../../../components/ui/Ui'

export type FeatureSettingsDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  detail: FeatureDetailView
  onRemove: () => void
}

/** The Settings button and dialog: feature metadata and the danger zone. */
export function FeatureSettingsDialog(props: FeatureSettingsDialogProps) {
  const { detail } = props
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogTrigger asChild>
        <Button variant='outline' size='sm'>
          <SettingsIcon data-icon='inline-start' />
          Settings
        </Button>
      </DialogTrigger>
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>Feature settings</DialogTitle>
          <DialogDescription>
            Inspect feature metadata, or remove the feature and its local state.
          </DialogDescription>
        </DialogHeader>

        <dl className='grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 border border-border bg-muted/20 p-3 text-xs'>
          <dt className='text-muted-foreground'>Feature</dt>
          <dd className='truncate font-mono'>{detail.feature.id}</dd>
          <dt className='text-muted-foreground'>Status</dt>
          <dd>
            <StatusBadge status={detail.summary.status} />
          </dd>
          <dt className='text-muted-foreground'>Plan</dt>
          <dd className='truncate font-mono'>{detail.planVersion}</dd>
          <dt className='text-muted-foreground'>State revision</dt>
          <dd className='font-mono'>{detail.stateRevision}</dd>
          <dt className='text-muted-foreground'>Owners</dt>
          <dd>{detail.summary.owners.join(', ') || '—'}</dd>
        </dl>

        <div className='border border-destructive/30 p-3'>
          <h3 className='text-sm font-medium text-destructive'>Danger zone</h3>
          <p className='mt-1 text-xs text-muted-foreground'>
            Removing the feature deletes its definitions, local execution state, branches,
            and worktrees. This cannot be undone from Agent Center.
          </p>
          <Button
            variant='outline'
            size='sm'
            className='mt-3 text-destructive hover:bg-destructive/10 hover:text-destructive'
            onClick={props.onRemove}
          >
            <Trash2Icon data-icon='inline-start' />
            Remove feature
          </Button>
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant='outline'>Close</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
