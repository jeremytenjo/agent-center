import {
  type MergeReviewActionResult,
  readMergeReviewStore,
  type MergeReview,
  writeReviewStore,
  storeSchemaVersion,
} from '../mergeReviewStore/mergeReviewStore'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'
import { withLocalStoreLock } from '../../notifications/notifications'
import {
  reviewLockName,
  findReview,
  blockedUnlocked,
  latestRevision,
  nowIso,
  captureReviewGitEvidence,
} from '../mergeReviewShared/mergeReviewShared'
import { reviewContext } from '../reviewContext/reviewContext'
import { appendFeatureAgentMessages } from '../../featureAgents/featureAgentActivity/featureAgentActivity'
import { markedMergedUnlocked } from '../mergeReviewShared/mergeReviewShared'

/**
 * Record explicit approval for the exact plan and revisions the user is
 * looking at. Nothing is merged here; every precondition is rechecked first so
 * a stale UI cannot approve a revision set that has since changed.
 */
export async function approveMergeReview(props: {
  root: string
  featureId: string
  reviewId: string
  approvedBy: string
  expectedPlanVersion?: string
  expectedRevisionKey?: string
  /** Tell the feature agent to merge from the review panel; off when the merge follows at once. */
  announce?: boolean
}): Promise<MergeReviewActionResult> {
  const approvedBy = props.approvedBy.trim()
  if (!approvedBy)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Identify who is approving the merge.',
    })
  return withLocalStoreLock({
    root: props.root,
    name: reviewLockName,
    run: async () => {
      const store = await readMergeReviewStore({ root: props.root })
      const review = findReview({
        reviews: store.reviews,
        featureId: props.featureId,
        reviewId: props.reviewId,
      })
      if (review.status === 'merged') return { status: 'merged', review }
      if (review.status === 'superseded')
        return blockedUnlocked({
          root: props.root,
          review,
          reason: 'This review was superseded by a newer verified state.',
        })
      const context = await reviewContext({
        root: props.root,
        featureId: props.featureId,
      })
      if (
        props.expectedPlanVersion &&
        props.expectedPlanVersion !== context.bundle.planVersion
      ) {
        return blockedUnlocked({
          root: props.root,
          review,
          reason:
            'The plan changed since this review was opened. Open the current review before approving.',
        })
      }
      if (props.expectedRevisionKey && props.expectedRevisionKey !== review.revisionKey) {
        return blockedUnlocked({
          root: props.root,
          review,
          reason: 'The verified revisions changed since this review was opened.',
        })
      }
      if (!context.revisionKey)
        return blockedUnlocked({
          root: props.root,
          review,
          reason: 'The feature is no longer fully verified for the current plan.',
        })
      if (
        context.revisionKey !== review.revisionKey ||
        context.bundle.planVersion !== review.planVersion
      ) {
        return blockedUnlocked({
          root: props.root,
          review,
          reason:
            'The verified revisions changed since this review was opened. Approve the current review instead.',
          clearApproval: true,
        })
      }
      if (context.gate.status === 'merged')
        return markedMergedUnlocked({
          root: props.root,
          review,
          revision: latestRevision({ review }),
        })
      if (context.gate.status !== 'unmerged')
        return blockedUnlocked({ root: props.root, review, reason: context.gate.reason })
      const now = nowIso()
      const approved: MergeReview = {
        ...review,
        status: 'approved',
        blockedReason: undefined,
        approval: {
          approvedBy,
          approvedAt: now,
          planVersion: review.planVersion,
          revisionKey: review.revisionKey,
        },
        updatedAt: now,
      }
      const reviews = store.reviews.map((candidate) =>
        candidate.id === approved.id ? approved : candidate,
      )
      await writeReviewStore({
        root: props.root,
        store: { schemaVersion: storeSchemaVersion, reviews },
      })
      await captureReviewGitEvidence({ root: props.root, review: approved })
      if (props.announce !== false)
        await appendFeatureAgentMessages({
          root: props.root,
          featureId: review.featureId,
          agentId: review.agentId,
          messages: [
            {
              role: 'agent',
              text: `Merge approved by ${approvedBy} for plan ${review.planVersion}. The verified revisions are still current; perform the local merge from the review panel to update local main.`,
            },
          ],
        }).catch(() => undefined)
      return { status: 'approved', review: approved }
    },
  })
}
