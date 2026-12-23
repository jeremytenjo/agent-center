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
      const now = nowIso()
      if (!context.revisionKey) {
        // The feature is no longer fully verified for the current plan. Retire
        // open reviews so the inbox never points at stale merge approval.
        if (context.gate.status !== 'merged') {
          const { reviews, superseded } = supersedeOthers({
            reviews: store.reviews,
            featureId: props.featureId,
            keepId: '',
            now,
          })
          if (superseded.length > 0) {
            await writeReviewStore({
              root: props.root,
              store: { schemaVersion: storeSchemaVersion, reviews },
            })
            await archiveReviewNotifications({ root: props.root, reviews: superseded })
          }
        }
        return []
      }
      const revisionKey = context.revisionKey
      const planVersion = context.bundle.planVersion
      const notificationKey = notificationKeyFor({
        featureId: props.featureId,
        planVersion,
        revisionKey,
      })
      const notificationId = notificationIdForKey({ dedupeKey: notificationKey })
      const existing = store.reviews.find(
        (review) =>
          review.featureId === props.featureId &&
          review.planVersion === planVersion &&
          review.revisionKey === revisionKey,
      )
      if (context.gate.status === 'merged') {
        const open = store.reviews.filter(
          (review) =>
            review.featureId === props.featureId &&
            review.status !== 'superseded' &&
            review.status !== 'merged',
        )
        if (existing && !existing.mergedAt) {
          const merged: MergeReview = {
            ...existing,
            status: 'merged',
            mergedAt: now,
            updatedAt: now,
            blockedReason: undefined,
          }
          const reviews = store.reviews.map((review) =>
            review.id === merged.id ? merged : review,
          )
          await writeReviewStore({
            root: props.root,
            store: { schemaVersion: storeSchemaVersion, reviews },
          })
          await archiveReviewNotifications({ root: props.root, reviews: [merged] })
          return [merged]
        }
        if (open.length > 0) {
          let reviews = store.reviews
          open.forEach((review) => {
            const merged: MergeReview = {
              ...review,
              status: 'merged',
              mergedAt: now,
              updatedAt: now,
              blockedReason: undefined,
            }
            reviews = reviews.map((candidate) =>
              candidate.id === merged.id ? merged : candidate,
            )
          })
          await writeReviewStore({
            root: props.root,
            store: { schemaVersion: storeSchemaVersion, reviews },
          })
          await archiveReviewNotifications({
            root: props.root,
            reviews: open.map((review) => ({ ...review, status: 'merged' as const })),
          })
        }
        return []
      }
      if (existing) {
        if (existing.status === 'superseded') return []
        if (context.gate.status === 'unknown' && existing.status !== 'blocked') {
          const blocked: MergeReview = {
            ...existing,
            status: 'blocked',
            blockedReason: context.gate.reason,
            updatedAt: now,
          }
          const reviews = store.reviews.map((review) =>
            review.id === blocked.id ? blocked : review,
          )
          await writeReviewStore({
            root: props.root,
            store: { schemaVersion: storeSchemaVersion, reviews },
          })
          return []
        }
        if (context.gate.status === 'unmerged' && existing.status === 'blocked') {
          // The condition that blocked the review (for example a dirty file) is
          // gone; restore the current approval state instead of leaving a stale
          // blocked label in the inbox and review panel.
          const healed: MergeReview = {
            ...existing,
            status: existing.approval ? 'approved' : 'awaiting-approval',
            blockedReason: undefined,
            updatedAt: now,
          }
          const reviews = store.reviews.map((review) =>
            review.id === healed.id ? healed : review,
          )
          await writeReviewStore({
            root: props.root,
            store: { schemaVersion: storeSchemaVersion, reviews },
          })
          return []
        }
        await upsertNotifications({
          root: props.root,
          notifications: [
            {
              id: existing.notificationId,
              kind: 'merge-review',
              featureId: props.featureId,
              agentId: existing.agentId,
              title: `${context.bundle.feature.title} is ready to merge`,
              body: 'Its verified work is waiting for your approval. Approve the merge to put it on main.',
              dedupeKey: notificationKey,
              reviewId: existing.id,
            },
          ],
        })
        return []
      }
      const summary = summaryFor({
        feature: context.bundle.feature,
        state: context.bundle.state,
        planVersion,
        revisions: context.revisions,
        gateReason: context.gate.reason,
      })
      const marker = mergeReviewMarker({ planVersion, revisionKey })
      const agentId = await ensureReviewAgent({
        root: props.root,
        bundle: context.bundle,
        marker,
        summary,
      })
      const review: MergeReview = {
        id: reviewIdFor({ featureId: props.featureId, planVersion, revisionKey }),
        featureId: props.featureId,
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
        ...(context.gate.status === 'unmerged'
          ? {}
          : { blockedReason: context.gate.reason }),
      }
      const { reviews, superseded } = supersedeOthers({
        reviews: store.reviews,
        featureId: props.featureId,
        keepId: review.id,
        now,
      })
      await writeReviewStore({
        root: props.root,
        store: { schemaVersion: storeSchemaVersion, reviews: [...reviews, review] },
      })
      await archiveReviewNotifications({ root: props.root, reviews: superseded })
      await upsertNotifications({
        root: props.root,
        notifications: [
          {
            id: notificationId,
            kind: 'merge-review',
            featureId: props.featureId,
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
      return [review]
    },
  })
}
