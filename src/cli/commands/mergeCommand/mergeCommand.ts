import { withApprovalAuthority } from '../../../core/approvals/approvalAuthority/approvalAuthority'
import {
  approveAndMerge,
  requireOpenMergeReview,
} from '../../../core/agents/mergeReview/approveAndMerge/approveAndMerge'
import { syncMergeReviews } from '../../../core/agents/mergeReview/syncMergeReviews/syncMergeReviews'
import { AgentCenterError, ERROR_CODES } from '../../../core/errors/AgentCenterError'
import { getStringFlag } from '../../parseArgs/parseArgs'
import { resolveApprover } from '../common'
import type { CommandContext, CommandResult } from '../types'

/**
 * `ac merge <feature-id>`: approve the feature's verified work and fast-forward
 * local main in one step. An agent may do it only when the project leaves
 * merging to agents or the person handed this merge over.
 */
export async function runMergeCommand(props: CommandContext): Promise<CommandResult> {
  const featureId =
    props.args.positionals[1] ?? getStringFlag({ args: props.args, name: 'feature' })
  if (!featureId)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message:
        'A feature id is required. Example: ac merge user-onboarding --by <name> --confirm-human',
    })
  const approver = resolveApprover({ args: props.args, action: 'Merging verified work' })
  await syncMergeReviews({ root: props.root })
  const review = await requireOpenMergeReview({ root: props.root, featureId })
  const result = await withApprovalAuthority({
    root: props.root,
    featureId,
    approver,
    kind: 'merge',
    target: 'merge',
    run: () =>
      approveAndMerge({
        root: props.root,
        featureId,
        reviewId: review.id,
        approvedBy: approver.by,
        expectedPlanVersion: review.planVersion,
        expectedRevisionKey: review.revisionKey,
      }),
  })
  return {
    data: { featureId, ...result },
    human:
      result.status === 'merged'
        ? `Merged ${featureId} into local main${result.review.mergedRevision ? ` at ${result.review.mergedRevision.slice(0, 12)}` : ''}.`
        : `Not merged: ${result.reason ?? result.status}.`,
  }
}
