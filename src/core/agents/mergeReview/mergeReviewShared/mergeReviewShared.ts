import { type GitResult, runGitSync } from '../../../git/runGit/runGit'
import { queueActivity } from '../../../activity/activityQueue/activityQueue'
import { projectGitMergeEvidence } from '../../../activity/gitActivity/gitEvidence/gitEvidence'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'
import {
  type MergeReview,
  type MergeReviewActionResult,
  readMergeReviewStore,
  writeReviewStore,
  storeSchemaVersion,
} from '../mergeReviewStore/mergeReviewStore'
import { archiveReviewNotifications } from '../reviewConversations/reviewConversations'
import { appendFeatureAgentMessages } from '../../featureAgents/featureAgentActivity/featureAgentActivity'

export const reviewLockName = 'merge-reviews'

export const nowIso = (): string => new Date().toISOString()

export function git(props: { root: string; args: string[] }): GitResult {
  return runGitSync({
    ...props,
    maxBuffer: 1024 * 1024,
    env: { GIT_OPTIONAL_LOCKS: '0' },
  })
}

export async function captureReviewGitEvidence(props: {
  root: string
  review: MergeReview
}) {
  await queueActivity({
    root: props.root,
    projectBatch: () => ({
      events: [],
      gitEvidence: projectGitMergeEvidence({ reviews: [props.review] }).evidence,
    }),
  }).captured
}

export const supersedeOthers = (props: {
  reviews: MergeReview[]
  featureId: string
  keepId: string
  now: string
}): { reviews: MergeReview[]; superseded: MergeReview[] } => {
  const superseded: MergeReview[] = []
  const reviews = props.reviews.map((review) => {
    if (review.featureId !== props.featureId || review.id === props.keepId) return review
    if (!['awaiting-approval', 'approved', 'blocked'].includes(review.status))
      return review
    const next: MergeReview = { ...review, status: 'superseded', updatedAt: props.now }
    superseded.push(next)
    return next
  })
  return { reviews, superseded }
}

export const findReview = (props: {
  reviews: MergeReview[]
  featureId: string
  reviewId: string
}): MergeReview => {
  const review = props.reviews.find(
    (candidate) =>
      candidate.id === props.reviewId && candidate.featureId === props.featureId,
  )
  if (!review) {
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: 'This merge review no longer exists.',
      details: { featureId: props.featureId, reviewId: props.reviewId },
    })
  }
  return review
}

export const blockedUnlocked = async (props: {
  root: string
  review: MergeReview
  reason: string
  clearApproval?: boolean
}): Promise<MergeReviewActionResult> => {
  const store = await readMergeReviewStore({ root: props.root })
  const current =
    store.reviews.find((candidate) => candidate.id === props.review.id) ?? props.review
  const { approval: _approval, ...withoutApproval } = current
  const next: MergeReview = {
    ...(props.clearApproval ? withoutApproval : current),
    status: 'blocked',
    blockedReason: props.reason,
    updatedAt: nowIso(),
  }
  const reviews = store.reviews.map((review) => (review.id === next.id ? next : review))
  await writeReviewStore({
    root: props.root,
    store: { schemaVersion: storeSchemaVersion, reviews },
  })
  return { status: 'blocked', review: next, reason: props.reason }
}

export const latestRevision = (props: { review: MergeReview }): string =>
  props.review.revisions
    .map((revision) => revision.revision)
    .sort()
    .at(-1) ?? props.review.revisionKey

export const markedMergedUnlocked = async (props: {
  root: string
  review: MergeReview
  revision: string
  operation?: MergeReview['mergeOperation']
}): Promise<MergeReviewActionResult> => {
  const store = await readMergeReviewStore({ root: props.root })
  const current =
    store.reviews.find((candidate) => candidate.id === props.review.id) ?? props.review
  const now = nowIso()
  const next: MergeReview = {
    ...current,
    status: 'merged',
    mergedAt: now,
    mergedRevision: props.revision,
    mergeOperation: props.operation,
    blockedReason: undefined,
    updatedAt: now,
  }
  const reviews = store.reviews.map((review) => (review.id === next.id ? next : review))
  await writeReviewStore({
    root: props.root,
    store: { schemaVersion: storeSchemaVersion, reviews },
  })
  await captureReviewGitEvidence({ root: props.root, review: next })
  await archiveReviewNotifications({ root: props.root, reviews: [next] })
  await appendFeatureAgentMessages({
    root: props.root,
    featureId: next.featureId,
    agentId: next.agentId,
    messages: [
      {
        role: 'agent',
        text: `Merged the approved verified revisions into local main at ${props.revision}.`,
      },
    ],
  }).catch(() => undefined)
  return { status: 'merged', review: next }
}
