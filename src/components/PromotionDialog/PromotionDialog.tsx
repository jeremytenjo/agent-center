import { useState } from 'react'
import type { PromotionSelection } from '../../core/git/previewPromotion/previewPromotion'
import type { HostView } from '../PreviewWorkspace/NativePreview'
import { Button } from '../ui/button'
import { Checkbox } from '../ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog'

export type PromotionReview = NonNullable<
  Extract<HostView, { available: true }>['promotion']
>

export function PromotionDialog(props: {
  review: PromotionReview
  close: () => void
  promote: (selection: PromotionSelection) => Promise<void>
  busy: boolean
  error: string
}) {
  const { main, summary, candidates } = props.review
  const [branches, setBranches] = useState(() =>
    candidates.filter((item) => !item.blocked).map((item) => item.branch),
  )
  const selected = candidates
    .filter((item) => branches.includes(item.branch))
    .map(({ branch, head }) => ({ branch, head }))
  const ready = Boolean(selected.length || summary)
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !props.busy) props.close()
      }}
    >
      <DialogContent className='max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-lg [app-region:no-drag]'>
        <DialogHeader>
          <DialogTitle>Promote to Agent Center</DialogTitle>
          <DialogDescription>
            Uncheck any changes you want to leave out. Preview will build the update
            before merging into local main. Click Update in Agent Center when you’re ready
            to switch.
          </DialogDescription>
        </DialogHeader>
        <div className='flex min-h-0 flex-col gap-3 overflow-y-auto p-1'>
          <div className='rounded-lg bg-muted/50 p-3'>
            <p className='font-medium'>Local main · {main.slice(0, 7)}</p>
            {summary ? (
              <details className='mt-1 text-xs text-muted-foreground'>
                <summary className='cursor-pointer'>
                  {summary.total} {summary.total === 1 ? 'commit' : 'commits'} included{' '}
                  {summary.total > summary.changes.length ? '(showing latest 30)' : ''}
                </summary>
                {summary.changes.map((change) => (
                  <p className='mt-1 break-words' key={change.commit}>
                    {change.commit} {change.subject}
                  </p>
                ))}
              </details>
            ) : (
              <p className='text-xs text-muted-foreground'>Already promoted</p>
            )}
          </div>
          {candidates.map((item) => (
            <div
              className='flex items-start gap-3 border-b pb-3 last:border-0'
              key={item.branch}
            >
              <Checkbox
                className='mt-0.5'
                checked={branches.includes(item.branch)}
                disabled={Boolean(item.blocked) || props.busy}
                id={item.branch}
                onCheckedChange={(checked) =>
                  setBranches((current) =>
                    checked
                      ? [...current, item.branch]
                      : current.filter((name) => name !== item.branch),
                  )
                }
              />
              <div className='flex min-w-0 flex-1 flex-col gap-1'>
                <label
                  htmlFor={item.branch}
                  className='text-pretty font-medium break-words'
                >
                  {item.commits[0]?.replace(/^[a-f0-9]+ /, '') || 'Uncommitted changes'}
                </label>
                {item.blocked ? (
                  <p className='text-xs text-muted-foreground'>{item.blocked}</p>
                ) : null}
                <details className='text-xs text-muted-foreground'>
                  <summary className='cursor-pointer'>
                    {item.commits.length}{' '}
                    {item.commits.length === 1 ? 'commit' : 'commits'} ·{' '}
                    {item.files.length} {item.files.length === 1 ? 'file' : 'files'}
                  </summary>
                  <p className='my-2 break-all'>{item.branch}</p>
                  {item.commits.map((line) => (
                    <p className='mb-1 break-words' key={line}>
                      {line}
                    </p>
                  ))}
                  {item.files.map((file) => (
                    <p className='font-mono break-all' key={file}>
                      {file}
                    </p>
                  ))}
                </details>
              </div>
            </div>
          ))}
          <p className='text-xs text-pretty text-muted-foreground'>
            Uncommitted checkout edits and unselected branches stay in Preview.
          </p>
          {props.error ? (
            <p role='alert' className='text-sm text-destructive'>
              {props.error}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant='outline' disabled={props.busy} onClick={props.close}>
            Cancel
          </Button>
          <Button
            disabled={!ready || props.busy}
            onClick={() => void props.promote({ main, selected })}
          >
            {props.busy
              ? 'Promoting…'
              : selected.length
                ? 'Merge and promote'
                : 'Promote main'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
