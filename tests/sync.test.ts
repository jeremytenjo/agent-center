import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { loadFeatureDetail } from '../src/core/features/loadFeatureDetail/loadFeatureDetail'
import { listFeatures } from '../src/core/features/listFeatures/listFeatures'
import { claimTask } from '../src/core/tasks/taskLifecycle/taskClaims/taskClaims'

import { createTempRepository } from './helpers/fixtures'

test('CLI/core mutations are visible to subsequent UI reads without a separate cache', async () => {
  const fixture = await createTempRepository()
  try {
    const before = await listFeatures({ root: fixture.root })
    assert.equal(before.features[0].taskProgress.counts.ready, 1)
    assert.equal(before.features[0].taskProgress.counts.in_progress, 0)

    await claimTask({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      taskId: 'T-01',
      agent: 'codex',
      session: 'session-1',
    })

    const after = await listFeatures({ root: fixture.root })
    assert.equal(after.features[0].taskProgress.counts.in_progress, 1)
    assert.equal(after.features[0].taskProgress.counts.ready, 0)

    const detail = await loadFeatureDetail({
      root: fixture.root,
      featureId: fixture.featureId,
      includeRepository: false,
    })
    assert.equal(
      detail.detail.tasks.find((task) => task.task.id === 'T-01')?.effectiveStatus,
      'in_progress',
    )
    assert.equal(
      detail.detail.tasks.find((task) => task.task.id === 'T-01')?.state.claimedBy,
      'codex',
    )
  } finally {
    await fixture.cleanup()
  }
})

test('external definition changes invalidate the approved plan version on the next read', async () => {
  const fixture = await createTempRepository()
  try {
    const before = await loadFeatureDetail({
      root: fixture.root,
      featureId: fixture.featureId,
      includeRepository: false,
    })
    assert.equal(before.detail.summary.approval.approved, true)

    const entryFile = join(fixture.root, 'features', fixture.featureId, 'feature.ts')
    const source = await readFile(entryFile, 'utf8')
    await writeFile(
      entryFile,
      source.replace(
        `"description": "The user can complete the workflow."`,
        `"description": "The user can complete the updated workflow."`,
      ),
      'utf8',
    )

    const after = await loadFeatureDetail({
      root: fixture.root,
      featureId: fixture.featureId,
      includeRepository: false,
    })
    assert.notEqual(after.detail.planVersion, before.detail.planVersion)
    assert.equal(after.detail.summary.approval.approved, false)
    assert.equal(after.detail.summary.approval.stale, true)
    assert.ok(after.detail.summary.approval.changedSections.includes('Requirements'))
    assert.ok(after.detail.validation.errors.some((finding) => finding.code === 'AC226'))
  } finally {
    await fixture.cleanup()
  }
})
