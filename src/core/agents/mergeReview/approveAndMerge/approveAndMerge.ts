import { approveMergeReview } from '../approveMergeReview/approveMergeReview'
import { mergeApprovedReview } from '../mergeReview'
import {
  listMergeReviews,
  type MergeReview,
  type MergeReviewActionResult,
} from '../mergeReviewStore/mergeReviewStore'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'

/**
 * Approve a merge review and perform the local merge in one step. Both steps
 * recheck that the exact plan and revisions are still current, so this is as
 * safe as approving and merging separately; it stops at the first block.
 */
export async function approveAndMerge(props: {
  root: string
  featureId: string
  reviewId: string
  approvedBy: string
  expectedPlanVersion?: string
  expectedRevisionKey?: string
}): Promise<MergeReviewActionResult> {
  const approved = await approveMergeReview({ ...props, announce: false })
  if (approved.status !== 'approved') return approved
  return mergeApprovedReview(props)
}

/** The feature's newest merge review that has not merged or been superseded, if any. */
export async function findOpenMergeReview(props: {
  root: string
  featureId: string
}): Promise<MergeReview | undefined> {
  const reviews = await listMergeReviews(props)
  return reviews.find(
    (review) =>
      review.status === 'awaiting-approval' ||
      review.status === 'approved' ||
      review.status === 'blocked',
  )
}

/** Like `findOpenMergeReview`, but explains when there is nothing to merge. */
export async function requireOpenMergeReview(props: {
  root: string
  featureId: string
}): Promise<MergeReview> {
  const review = await findOpenMergeReview(props)
  if (!review)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidTransition,
      message: `Feature ${props.featureId} has no verified work waiting to merge.`,
    })
  return review
}
