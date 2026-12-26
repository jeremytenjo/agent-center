import { useMemo, useState } from 'react'
import { useHostCapability } from '../../../utils/host/host/hostCapabilities'
import useSWR from 'swr'
import { GitBranchIcon } from 'lucide-react'
import { Button } from '../../../components/ui/button'
import { ErrorMessage } from '../../../components/ui/ErrorMessage/ErrorMessage'
import { Badge } from '../../../components/ui/Ui'
import {
  Card,
  CardContent,
  CardFooter,
  CardFooterActions,
  CardFooterHint,
  CardHeader,
} from '../../../components/ui/card'
import { useReviewerIdentity } from '../../../utils/features/useReviewerIdentity/useReviewerIdentity'
import { cn } from 'cn'
import { apiGet, apiPost } from '../../../utils/api/api/api'
import { type MergeReviewActionResponse, type MergeReviewView } from '../agentCenterTypes'

/** Resolve a notification to the agent conversation it belongs to. */
export const mergeReviewStatusLabel: Record<MergeReviewView['status'], string> = {
  'awaiting-approval': 'Awaiting approval',
  approved: 'Approved',
  merged: 'Merged',
  blocked: 'Blocked',
  superseded: 'Superseded',
}

export const mergeReviewTone = (props: {
  status: MergeReviewView['status']
}): 'warn' | 'review' | 'good' | 'bad' | 'neutral' => {
  if (props.status === 'merged') return 'good'
  if (props.status === 'approved') return 'review'
  if (props.status === 'blocked') return 'bad'
  if (props.status === 'awaiting-approval') return 'warn'
  return 'neutral'
}

/** The merge target, plan, task revisions, approval and merged revision. */
function MergeReviewFacts(props: { review: MergeReviewView }) {
  const { review } = props
  return (
    <dl className='grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-xs'>
      <dt className='text-muted-foreground'>Target</dt>
      <dd className='truncate'>local {review.targetBranch}</dd>
      <dt className='text-muted-foreground'>Plan</dt>
      <dd className='truncate font-mono text-[11px]'>{review.planVersion}</dd>
      <dt className='text-muted-foreground'>Revisions</dt>
      <dd className='flex flex-col gap-0.5'>
        {review.revisions.map((revision) => (
          <span key={revision.taskId} className='truncate font-mono text-[11px]'>
            {revision.taskId} {revision.revision.slice(0, 12)}
          </span>
        ))}
      </dd>
      {review.approval ? (
        <>
          <dt className='text-muted-foreground'>Approved by</dt>
          <dd className='truncate'>
            {review.approval.approvedBy} ·{' '}
            {new Date(review.approval.approvedAt).toLocaleString()}
          </dd>
        </>
      ) : null}
      {review.mergedRevision ? (
        <>
          <dt className='text-muted-foreground'>Merged</dt>
          <dd className='truncate font-mono text-[11px]'>
            {review.mergedRevision.slice(0, 12)}
          </dd>
        </>
      ) : null}
    </dl>
  )
}

export function MergeReviewPanel(props: {
  featureId: string
  agentId: string
  className?: string
}) {
  const { reviewer } = useReviewerIdentity()
  const path = `/api/features/${encodeURIComponent(props.featureId)}/merge-reviews`
  const approvals = useHostCapability('featureApprovals')
  const { data, mutate } = useSWR<{ reviews: MergeReviewView[] }>(
    approvals ? path : null,
    (requestPath: string) =>
      apiGet<{ reviews: MergeReviewView[] }>({ path: requestPath }),
    {
      refreshInterval: 5000,
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  )
  const [busy, setBusy] = useState<'approve-and-merge' | 'merge' | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionNotice, setActionNotice] = useState<string | null>(null)
  const review = useMemo(
    () =>
      (data?.reviews ?? [])
        .filter(
          (candidate) =>
            candidate.featureId === props.featureId &&
            candidate.agentId === props.agentId &&
            candidate.status !== 'superseded',
        )
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0],
    [data, props.featureId, props.agentId],
  )
  if (!review) return null
  const act = async (action: 'approve-and-merge' | 'merge'): Promise<void> => {
    if (!reviewer) {
      setActionError('Set a git user.name or user.email so the approval has an author.')
      return
    }
    setBusy(action)
    setActionError(null)
    setActionNotice(null)
    try {
      const result = await apiPost<MergeReviewActionResponse>({
        path: `${path}/${encodeURIComponent(review.id)}/${action}`,
        body: {
          approvedBy: reviewer,
          expectedPlanVersion: review.planVersion,
          expectedRevisionKey: review.revisionKey,
        },
      })
      if (result.status === 'blocked')
        setActionError(result.reason ?? 'The merge could not proceed.')
      else if (result.status === 'merged')
        setActionNotice(
          result.review.mergedRevision
            ? `Merged ${result.review.mergedRevision.slice(0, 12)} into local main.`
            : 'Merged into local main.',
        )
      else setActionNotice('Merge approved. Confirm the local merge when you are ready.')
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(null)
    }
  }
  const canApprove = review.status === 'awaiting-approval' || review.status === 'blocked'
  const canMerge = review.status === 'approved'
  return (
    <Card className={cn('shrink-0 border-border/70 bg-card/60', props.className)}>
      <CardHeader className='gap-1.5 p-3'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <span className='flex items-center gap-1.5 text-sm font-medium'>
            <GitBranchIcon
              aria-hidden='true'
              className='size-3.5 text-muted-foreground'
            />
            Merge review
          </span>
          <Badge tone={mergeReviewTone({ status: review.status })}>
            {mergeReviewStatusLabel[review.status]}
          </Badge>
        </div>
        <p className='max-h-36 overflow-y-auto whitespace-pre-line text-xs text-muted-foreground text-pretty'>
          {review.summary}
        </p>
      </CardHeader>
      <CardContent className='flex flex-col gap-2 p-3 pt-0'>
        <MergeReviewFacts review={review} />
        {review.status === 'blocked' && review.blockedReason ? (
          <ErrorMessage size='sm' message={review.blockedReason} />
        ) : null}
        {actionError ? <ErrorMessage size='sm' message={actionError} /> : null}
        {actionNotice ? (
          <p role='status' className='text-xs text-success text-pretty'>
            {actionNotice}
          </p>
        ) : null}
      </CardContent>
      {canApprove || canMerge || !reviewer ? (
        <CardFooter className='p-3'>
          {!reviewer ? (
            <CardFooterHint>
              Set a git user.name or user.email to approve the merge.
            </CardFooterHint>
          ) : null}
          {canApprove || canMerge ? (
            <CardFooterActions>
              {review.status === 'awaiting-approval' || review.status === 'blocked' ? (
                <Button
                  type='button'
                  size='sm'
                  variant='success'
                  disabled={busy !== null || !reviewer}
                  onClick={() => void act('approve-and-merge')}
                >
                  {busy === 'approve-and-merge' ? 'Merging…' : 'Approve and merge'}
                </Button>
              ) : null}
              {review.status === 'approved' ? (
                <Button
                  type='button'
                  size='sm'
                  variant='success'
                  disabled={busy !== null || !reviewer}
                  onClick={() => void act('merge')}
                >
                  {busy === 'merge' ? 'Merging…' : 'Merge into local main'}
                </Button>
              ) : null}
            </CardFooterActions>
          ) : null}
        </CardFooter>
      ) : null}
    </Card>
  )
}
