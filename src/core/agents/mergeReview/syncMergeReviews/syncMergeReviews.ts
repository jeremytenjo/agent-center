import {
  type MergeReviewSyncResult,
  listMergeReviews,
  type MergeReview,
  readMergeReviewStore,
  writeReviewStore,
  storeSchemaVersion,
  targetBranch,
} from '../mergeReviewStore/mergeReviewStore'
import { discoverFeatures } from '../../../features/discoverFeatures/discoverFeatures'
import { readBoundFeature } from '../../../runtime/boundFeature/boundFeature'
import {
  reviewContext,
  notificationKeyFor,
  summaryFor,
  mergeReviewMarker,
  reviewIdFor,
} from '../reviewContext/reviewContext'
import {
  withLocalStoreLock,
  notificationIdForKey,
  upsertNotifications,
} from '../../notifications/notifications'
import {
  reviewLockName,
  nowIso,
  supersedeOthers,
} from '../mergeReviewShared/mergeReviewShared'
import {
  archiveReviewNotifications,
  ensureReviewAgent,
} from '../reviewConversations/reviewConversations'

/**
 * Detect a fully verified, current-plan feature whose revisions are not on
 * local main yet. Repeated calls (refreshes, concurrent clients, restarts)
 * converge on one review record, one review agent, and one notification per
 * verified plan and revision set; a newer verified state supersedes the old
 * review instead of silently reusing it.
 */
export async function syncMergeReviews(props: {
  root: string
}): Promise<MergeReviewSyncResult> {
  const discovered = await discoverFeatures({ root: props.root })
  const boundFeatureId = readBoundFeature().featureId
  const features = boundFeatureId
    ? discovered.features.filter((feature) => feature.id === boundFeatureId)
    : discovered.features
  const created = (
    await Promise.all(
      features.map(async (feature) => {
        try {
          return await syncFeatureReview({ root: props.root, featureId: feature.id })
        } catch {
          // An unreadable feature keeps its existing reviews but does not stop the
          // other features from syncing; the feature views surface the diagnostic.
          return []
        }
      }),
    )
  ).flat()
  return { created, reviews: await listMergeReviews({ root: props.root }) }
}

type Context = Awaited<ReturnType<typeof reviewContext>>
type Store = Awaited<ReturnType<typeof readMergeReviewStore>>
type Sync = {
  root: string
  featureId: string
  context: Context
  store: Store
  now: string
}

const writeReviews = (props: { root: string; reviews: MergeReview[] }) =>
  writeReviewStore({
    root: props.root,
    store: { schemaVersion: storeSchemaVersion, reviews: props.reviews },
  })

const replaceReview = (props: { reviews: MergeReview[]; review: MergeReview }) =>
  props.reviews.map((review) => (review.id === props.review.id ? props.review : review))

const syncFeatureReview = async (props: {
  root: string
  featureId: string
}): Promise<MergeReview[]> => {
  const context = await reviewContext({ root: props.root, featureId: props.featureId })
  return withLocalStoreLock({
    root: props.root,
    name: reviewLockName,
    run: async () => {
      const store = await readMergeReviewStore({ root: props.root })
      const sync: Sync = { ...props, context, store, now: nowIso() }
      if (!context.revisionKey) {
        await retireOpenReviews({ sync })
        return []
      }
      const revisionKey = context.revisionKey
      const planVersion = context.bundle.planVersion
      const existing = store.reviews.find(
        (review) =>
          review.featureId === props.featureId &&
          review.planVersion === planVersion &&
          review.revisionKey === revisionKey,
      )
      if (context.gate.status === 'merged') return settleMergedReviews({ sync, existing })
      if (existing) {
        await refreshReview({ sync, existing })
        return []
      }
      return [await createReview({ sync, context })]
    },
  })
}

/**
 * The feature is no longer fully verified for the current plan. Retire open
 * reviews so the inbox never points at stale merge approval.
 */
async function retireOpenReviews(props: { sync: Sync }) {
  const { sync } = props
  if (sync.context.gate.status === 'merged') return
  const { reviews, superseded } = supersedeOthers({
    reviews: sync.store.reviews,
    featureId: sync.featureId,
    keepId: '',
    now: sync.now,
  })
  if (superseded.length === 0) return
  await writeReviews({ root: sync.root, reviews })
  await archiveReviewNotifications({ root: sync.root, reviews: superseded })
}

/** Marks the current review, or else every open review, merged once the work is on main. */
async function settleMergedReviews(props: {
  sync: Sync
  existing?: MergeReview
}): Promise<MergeReview[]> {
  const { sync, existing } = props
  const mergedCopy = (review: MergeReview): MergeReview => ({
    ...review,
    status: 'merged',
    mergedAt: sync.now,
    updatedAt: sync.now,
    blockedReason: undefined,
  })
  if (existing && !existing.mergedAt) {
    const merged = mergedCopy(existing)
    await writeReviews({
      root: sync.root,
      reviews: replaceReview({ reviews: sync.store.reviews, review: merged }),
    })
    await archiveReviewNotifications({ root: sync.root, reviews: [merged] })
    return [merged]
  }
  const open = sync.store.reviews.filter(
    (review) =>
      review.featureId === sync.featureId &&
      review.status !== 'superseded' &&
      review.status !== 'merged',
  )
  if (open.length > 0) {
    let reviews = sync.store.reviews
    open.forEach((review) => {
      reviews = replaceReview({ reviews, review: mergedCopy(review) })
    })
    await writeReviews({ root: sync.root, reviews })
    await archiveReviewNotifications({
      root: sync.root,
      reviews: open.map((review) => ({ ...review, status: 'merged' as const })),
    })
  }
  return []
}

/** Blocks or unblocks an existing review as the merge gate changes, or renews its notification. */
async function refreshReview(props: { sync: Sync; existing: MergeReview }) {
  const { sync, existing } = props
  const { gate } = sync.context
  if (existing.status === 'superseded') return
  if (gate.status === 'unknown' && existing.status !== 'blocked') {
    const blocked: MergeReview = {
      ...existing,
      status: 'blocked',
      blockedReason: gate.reason,
      updatedAt: sync.now,
    }
    await writeReviews({
      root: sync.root,
      reviews: replaceReview({ reviews: sync.store.reviews, review: blocked }),
    })
    return
  }
  if (gate.status === 'unmerged' && existing.status === 'blocked') {
    // The condition that blocked the review (for example a dirty file) is
    // gone; restore the current approval state instead of leaving a stale
    // blocked label in the inbox and review panel.
    const healed: MergeReview = {
      ...existing,
      status: existing.approval ? 'approved' : 'awaiting-approval',
      blockedReason: undefined,
      updatedAt: sync.now,
    }
    await writeReviews({
      root: sync.root,
      reviews: replaceReview({ reviews: sync.store.reviews, review: healed }),
    })
    return
  }
  await upsertNotifications({
    root: sync.root,
    notifications: [
      {
        id: existing.notificationId,
        kind: 'merge-review',
        featureId: sync.featureId,
        agentId: existing.agentId,
        title: `${sync.context.bundle.feature.title} is ready to merge`,
        body: 'Its verified work is waiting for your approval. Approve the merge to put it on main.',
        dedupeKey: notificationKeyFor({
          featureId: sync.featureId,
          planVersion: sync.context.bundle.planVersion,
          revisionKey: existing.revisionKey,
        }),
        reviewId: existing.id,
      },
    ],
  })
}

/** Opens a review with its agent and notification, superseding the feature's older reviews. */
async function createReview(props: {
  sync: Sync
  context: Extract<Context, { revisionKey: string }>
}) {
  const { sync, context } = props
  const { revisionKey } = context
  const { now } = sync
  const planVersion = context.bundle.planVersion
  const notificationKey = notificationKeyFor({
    featureId: sync.featureId,
    planVersion,
    revisionKey,
  })
  const notificationId = notificationIdForKey({ dedupeKey: notificationKey })
  const summary = summaryFor({
    feature: context.bundle.feature,
    state: context.bundle.state,
    planVersion,
    revisions: context.revisions,
    gateReason: context.gate.reason,
  })
  const agentId = await ensureReviewAgent({
    root: sync.root,
    bundle: context.bundle,
    marker: mergeReviewMarker({ planVersion, revisionKey }),
    summary,
  })
  const review: MergeReview = {
    id: reviewIdFor({ featureId: sync.featureId, planVersion, revisionKey }),
    featureId: sync.featureId,
    featureTitle: context.bundle.feature.title,
    targetBranch,
    planVersion,
    revisionKey,
    revisions: context.revisions,
    agentId,
    notificationId,
    status: context.gate.status === 'unmerged' ? 'awaiting-approval' : 'blocked',
    summary,
    createdAt: now,
    updatedAt: now,
    ...(context.gate.status === 'unmerged' ? {} : { blockedReason: context.gate.reason }),
  }
  const { reviews, superseded } = supersedeOthers({
    reviews: sync.store.reviews,
    featureId: sync.featureId,
    keepId: review.id,
    now,
  })
  await writeReviews({ root: sync.root, reviews: [...reviews, review] })
  await archiveReviewNotifications({ root: sync.root, reviews: superseded })
  await upsertNotifications({
    root: sync.root,
    notifications: [
      {
        id: notificationId,
        kind: 'merge-review',
        featureId: sync.featureId,
        agentId,
        title: `${context.bundle.feature.title} is ready to merge`,
        body:
          review.status === 'awaiting-approval'
            ? 'Its verified work is waiting for your approval. Approve the merge to put it on main.'
            : `Its verified work could not be prepared for merge. ${review.blockedReason ?? context.gate.reason}`,
        dedupeKey: notificationKey,
        reviewId: review.id,
      },
    ],
  })
  return review
}
