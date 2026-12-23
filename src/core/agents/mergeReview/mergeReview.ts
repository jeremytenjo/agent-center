import { archiveFeature } from '../../features/archiveFeature/archiveFeature'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'

import { inspectMergeGate } from '../../features/mergeGate/mergeGate'

import { withLocalStoreLock } from '../notifications/notifications'

import { reviewContext } from './reviewContext/reviewContext'
import {
  readMergeReviewStore,
  targetBranch,
  type MergeReviewActionResult,
} from './mergeReviewStore/mergeReviewStore'

import {
  reviewLockName,
  findReview,
  blockedUnlocked,
  latestRevision,
  git,
} from './mergeReviewShared/mergeReviewShared'
import { markedMergedUnlocked } from './mergeReviewShared/mergeReviewShared'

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
