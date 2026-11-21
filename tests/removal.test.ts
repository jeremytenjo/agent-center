import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { FeatureManagerError } from '../src/core/errors/FeatureManagerError'
import { removeFeature } from '../src/core/features/removeFeature/removeFeature'

import { createTempRepository } from './helpers/fixtures'

test('removes a feature directory and its execution state', async () => {
  const fixture = await createTempRepository()
  try {
    const removed = await removeFeature({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(removed.removedFeatureId, fixture.featureId)
    assert.equal(
      await stat(join(fixture.root, 'features', fixture.featureId)).catch(() => null),
      null,
    )
  } finally {
    await fixture.cleanup()
  }
})

test('refuses to remove an unknown feature', async () => {
  const fixture = await createTempRepository()
  try {
    await assert.rejects(
      () => removeFeature({ root: fixture.root, featureId: 'missing-feature' }),
      (error: unknown) =>
        error instanceof FeatureManagerError && error.code === 'E_FEATURE_NOT_FOUND',
    )
  } finally {
    await fixture.cleanup()
  }
})
