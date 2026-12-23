import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { mergeApprovedReview } from '../src/core/agents/mergeReview/mergeReview'
import { approveMergeReview } from '../src/core/agents/mergeReview/approveMergeReview/approveMergeReview'
import { syncMergeReviews } from '../src/core/agents/mergeReview/syncMergeReviews/syncMergeReviews'
import { listMergeReviews } from '../src/core/agents/mergeReview/mergeReviewStore/mergeReviewStore'
import { isFeatureArchived } from '../src/core/features/deriveFeatureStage/deriveFeatureStage'
import { loadFeatureBundle } from '../src/core/features/loadFeatureBundle/loadFeatureBundle'
import { mutateFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { createTempRepository } from './helpers/fixtures'

function git(props: { root: string; args: string[] }): string {
  return execFileSync('git', ['-C', props.root, ...props.args], {
    encoding: 'utf8',
  }).trim()
}

test('an approved merge archives the feature', async () => {
  const fixture = await createTempRepository()
  const root = fixture.root
  try {
    git({ root, args: ['init', '-b', 'main'] })
    git({ root, args: ['config', 'user.name', 'Test'] })
    git({ root, args: ['config', 'user.email', 'test@example.invalid'] })
    git({ root, args: ['add', '.'] })
    git({ root, args: ['commit', '-m', 'base'] })
    git({ root, args: ['checkout', '-b', 'work'] })
    await mkdir(join(root, 'src'), { recursive: true })
    await writeFile(join(root, 'src/workflow.ts'), 'implemented')
    git({ root, args: ['add', 'src/workflow.ts'] })
    git({ root, args: ['commit', '-m', 'implement T-01'] })
    const revision = git({ root, args: ['rev-parse', 'HEAD'] })
    await mutateFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
      mutate: (state) => ({
        state: {
          ...state,
          sectionApprovals: (
            ['summary', 'flow', 'architecture', 'tasks', 'evals'] as const
          ).map((section) => ({
            section,
            planVersion: fixture.planVersion,
            approvedBy: 'tester',
            approvedAt: new Date().toISOString(),
            actor: 'human' as const,
          })),
          tasks: {
            ...state.tasks,
            'T-01': {
              status: 'verified' as const,
              planVersion: fixture.planVersion,
              verifiedRevision: revision,
              verifiedBy: 'reviewer',
              verifiedAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              history: [],
            },
          },
        },
        result: true,
      }),
    })
    assert.equal(
      (await loadFeatureBundle({ root, featureId: fixture.featureId })).state.archive,
      undefined,
    )
    await syncMergeReviews({ root })
    const review = (await listMergeReviews({ root, featureId: fixture.featureId }))[0]!
    const approved = await approveMergeReview({
      root,
      featureId: fixture.featureId,
      reviewId: review.id,
      approvedBy: 'owner',
    })
    assert.equal(approved.status, 'approved')
    const merged = await mergeApprovedReview({
      root,
      featureId: fixture.featureId,
      reviewId: review.id,
      approvedBy: 'owner',
    })
    assert.equal(merged.status, 'merged')
    const bundle = await loadFeatureBundle({ root, featureId: fixture.featureId })
    assert.equal(isFeatureArchived(bundle.state), true)
    assert.equal(bundle.state.archive?.archivedBy, 'owner')
  } finally {
    await fixture.cleanup()
  }
})
