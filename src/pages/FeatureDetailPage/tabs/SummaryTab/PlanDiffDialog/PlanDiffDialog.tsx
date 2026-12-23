import { cn } from 'cn'
import { Alert, AlertDescription, AlertTitle } from '../../../../../components/ui/alert'
import { Button } from '../../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../../components/ui/dialog'
import { Skeleton } from '../../../../../components/ui/skeleton'
import type { SummaryReview } from '../useSummaryReview/useSummaryReview'

/** What changed in the plan since its last approval. */
export function PlanDiffDialog(props: { review: SummaryReview }) {
  const { planDiff, openPlanDiff, diffLoading, diffOpen, setDiffOpen, diffError } =
    props.review
  return (
    <Dialog open={diffOpen} onOpenChange={setDiffOpen}>
      <DialogContent className='max-h-[85vh] overflow-y-auto sm:max-w-5xl'>
        <DialogHeader>
          <DialogTitle>Changes since the last approved plan</DialogTitle>
          <DialogDescription>
            {planDiff?.baseCommit
              ? `Exact diff from commit ${planDiff.baseCommit.slice(0, 7)} to the current working tree.`
              : 'Exact diff from the last approved plan to the current working tree.'}
          </DialogDescription>
        </DialogHeader>
        {diffError ? (
          <Alert variant='destructive'>
            <AlertTitle>Could not load the diff</AlertTitle>
            <AlertDescription className='flex flex-col gap-2'>
              <span>{diffError}</span>
              <Button
                variant='outline'
                size='sm'
                className='w-fit'
                disabled={diffLoading}
                onClick={() => void openPlanDiff(true)}
              >
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}
        {diffLoading ? (
          <div
            role='status'
            aria-label='Loading diff'
            className='flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-3'
          >
            <span className='sr-only'>Loading diff…</span>
            {[0, 1, 2, 3, 4, 5].map((item) => (
              <Skeleton key={item} aria-hidden='true' className='h-3 w-full' />
            ))}
          </div>
        ) : planDiff && planDiff.diff.trim() ? (
          <pre className='max-h-[60vh] overflow-auto rounded-lg border border-border bg-muted/20 p-3 font-mono text-xs leading-relaxed'>
            {planDiff.diff.split('\n').map((line, index) => (
              <div
                key={`${index}-${line.slice(0, 20)}`}
                className={cn(
                  line.startsWith('+') && !line.startsWith('+++') && 'text-emerald-400',
                  line.startsWith('-') && !line.startsWith('---') && 'text-red-400',
                  line.startsWith('@@') && 'text-sky-400',
                )}
              >
                {line || ' '}
              </div>
            ))}
          </pre>
        ) : planDiff ? (
          <p className='text-sm text-muted-foreground'>
            No textual plan differences were found for this approval.
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
