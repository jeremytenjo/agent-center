import { queueActivity } from '../../activity/activityQueue/activityQueue'
import { projectGitMergeEvidence } from '../../activity/gitActivity/gitEvidence/gitEvidence'
import { runGitSync, type GitResult } from '../../git/runGit/runGit'
import { archiveFeature } from '../../features/archiveFeature/archiveFeature'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { discoverFeatures } from '../../features/discoverFeatures/discoverFeatures'
import { inspectMergeGate } from '../../features/mergeGate/mergeGate'
import { appendFeatureAgentMessages } from '../featureAgents/featureAgents'
import {
  notificationIdForKey,
  upsertNotifications,
  withLocalStoreLock,
} from '../notifications/notifications'
import { readBoundFeature } from '../../runtime/boundFeature/boundFeature'
import {
  reviewContext,
  notificationKeyFor,
  summaryFor,
  mergeReviewMarker,
  reviewIdFor,
} from './reviewContext/reviewContext'
import {
  listMergeReviews,
  readMergeReviewStore,
  writeReviewStore,
  storeSchemaVersion,
  targetBranch,
  type MergeReview,
  type MergeReviewSyncResult,
  type MergeReviewActionResult,
} from './mergeReviewStore/mergeReviewStore'
import {
  archiveReviewNotifications,
  ensureReviewAgent,
} from './reviewConversations/reviewConversations'
export {
  mergeReviewStatusSchema,
  mergeReviewSchema,
  readMergeReviewStore,
  listMergeReviews,
  mergeReviewForAgent,
} from './mergeReviewStore/mergeReviewStore'
export type {
  MergeReviewStatus,
  MergeReview,
  MergeReviewStore,
  MergeReviewSyncResult,
  MergeReviewActionResult,
} from './mergeReviewStore/mergeReviewStore'
export { mergeReviewMarker } from './reviewContext/reviewContext'
const reviewLockName = 'merge-reviews'

const nowIso = (): string => new Date().toISOString()

function git(props: { root: string; args: string[] }): GitResult {
  return runGitSync({
    ...props,
    maxBuffer: 1024 * 1024,
    env: { GIT_OPTIONAL_LOCKS: '0' },
  })
}

async function captureReviewGitEvidence(props: { root: string; review: MergeReview }) {
  await queueActivity({
    root: props.root,
    projectBatch: () => ({
      events: [],
      gitEvidence: projectGitMergeEvidence({ reviews: [props.review] }).evidence,
    }),
  }).captured
}

const supersedeOthers = (props: {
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

const findReview = (props: {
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

const blockedUnlocked = async (props: {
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

const markedMergedUnlocked = async (props: {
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

const latestRevision = (props: { review: MergeReview }): string =>
  props.review.revisions
    .map((revision) => revision.revision)
    .sort()
    .at(-1) ?? props.review.revisionKey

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

const mergeTipFor = (props: {
  root: string
  revisions: string[]
}): string | undefined => {
  const revisions = [...new Set(props.revisions)]
  if (revisions.length === 0) return undefined
  if (revisions.length === 1) return revisions[0]
  const tips = revisions.filter((candidate) =>
    revisions.every(
      (other) =>
        other === candidate ||
        git({ root: props.root, args: ['merge-base', '--is-ancestor', other, candidate] })
          .ok,
    ),
  )
  return tips.length === 1 ? tips[0] : undefined
}

/**
 * Perform the approved local merge. This never fetches, pushes, rebases, or
 * auto-resolves a conflict: it fast-forwards local main only when the exact
 * approved revisions are still current and clean, and reports anything else as
 * blocked with the repository untouched.
 */
export async function mergeApprovedReview(props: {
  root: string
  featureId: string
  reviewId: string
  approvedBy: string
  expectedPlanVersion?: string
  expectedRevisionKey?: string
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
      if (!review.approval)
        return blockedUnlocked({
          root: props.root,
          review,
          reason:
            'This merge has not been explicitly approved. Approve the identified revisions first.',
        })
      if (review.approval.approvedBy !== approvedBy)
        return blockedUnlocked({
          root: props.root,
          review,
          reason: `This merge was approved by ${review.approval.approvedBy}, not ${approvedBy}. The approval must come from the same person.`,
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
          reason: 'The plan changed since this merge was approved.',
          clearApproval: true,
        })
      }
      if (props.expectedRevisionKey && props.expectedRevisionKey !== review.revisionKey) {
        return blockedUnlocked({
          root: props.root,
          review,
          reason: 'The verified revisions changed since this merge was approved.',
          clearApproval: true,
        })
      }
      if (
        !context.revisionKey ||
        context.revisionKey !== review.revisionKey ||
        context.bundle.planVersion !== review.planVersion ||
        review.approval.planVersion !== review.planVersion ||
        review.approval.revisionKey !== review.revisionKey
      ) {
        return blockedUnlocked({
          root: props.root,
          review,
          reason:
            'The approval no longer matches the current verified revisions. Review and approve the current revisions again.',
          clearApproval: true,
        })
      }
      if (context.gate.status !== 'unmerged') {
        if (context.gate.status === 'merged')
          return markedMergedUnlocked({
            root: props.root,
            review,
            revision: latestRevision({ review }),
          })
        return blockedUnlocked({ root: props.root, review, reason: context.gate.reason })
      }
      const revisions = review.revisions.map((revision) => revision.revision)
      const tip = mergeTipFor({ root: props.root, revisions })
      if (!tip)
        return blockedUnlocked({
          root: props.root,
          review,
          reason:
            'The verified revisions do not share a safe fast-forward target. Nothing was merged; inspect the revisions before approving again.',
        })
      const main = git({
        root: props.root,
        args: ['rev-parse', '--verify', `refs/heads/${targetBranch}^{commit}`],
      })
      if (!main.ok)
        return blockedUnlocked({
          root: props.root,
          review,
          reason: `Local ${targetBranch} is unavailable. Create or update local ${targetBranch} and retry.`,
        })
      if (
        !git({
          root: props.root,
          args: ['merge-base', '--is-ancestor', main.stdout, tip],
        }).ok
      ) {
        return blockedUnlocked({
          root: props.root,
          review,
          reason: `Local ${targetBranch} has diverged from the approved verified revisions. Nothing was merged.`,
        })
      }
      const changedPathsResult = git({
        root: props.root,
        args: ['diff', '--name-only', main.stdout, tip],
      })
      if (!changedPathsResult.ok)
        return blockedUnlocked({
          root: props.root,
          review,
          reason:
            'The merge could not inspect the files it would update. Nothing was merged.',
        })
      const changedPaths = changedPathsResult.stdout
        .split('\n')
        .map((value) => value.trim())
        .filter(Boolean)
      if (changedPaths.length > 0) {
        const dirty = git({
          root: props.root,
          args: ['status', '--porcelain', '--untracked-files=all', '--', ...changedPaths],
        })
        if (!dirty.ok)
          return blockedUnlocked({
            root: props.root,
            review,
            reason: 'The merge could not inspect the working tree. Nothing was merged.',
          })
        if (dirty.stdout)
          return blockedUnlocked({
            root: props.root,
            review,
            reason:
              'The working tree has uncommitted changes for the files this merge would update. Commit or discard them before merging.',
          })
      }
      const branch = git({
        root: props.root,
        args: ['symbolic-ref', '--short', '-q', 'HEAD'],
      })
      const merged =
        branch.stdout === targetBranch
          ? git({ root: props.root, args: ['merge', '--ff-only', tip] })
          : git({
              root: props.root,
              args: ['update-ref', `refs/heads/${targetBranch}`, tip, main.stdout],
            })
      if (!merged.ok) {
        const detail = merged.stderr || merged.stdout || 'git refused the merge'
        return blockedUnlocked({
          root: props.root,
          review,
          reason: `The local merge did not complete: ${detail}. Nothing was force-resolved; inspect local ${targetBranch} before retrying.`,
        })
      }
      const after = await inspectMergeGate({
        root: props.root,
        feature: context.bundle.feature,
        state: context.bundle.state,
        planVersion: context.bundle.planVersion,
      })
      if (after.status !== 'merged') {
        return blockedUnlocked({
          root: props.root,
          review,
          reason: `The merge completed but current merge evidence could not be confirmed: ${after.reason}`,
        })
      }
      // A shipped feature becomes read-only as part of the merge that shipped it.
      await archiveFeature({
        root: props.root,
        featureId: props.featureId,
        by: approvedBy,
        reason: `Approved merge of ${review.revisionKey} into ${targetBranch}.`,
      })
      return markedMergedUnlocked({
        root: props.root,
        review,
        revision: tip,
        operation: { previousTargetRevision: main.stdout, strategy: 'fast-forward' },
      })
    },
  })
}
