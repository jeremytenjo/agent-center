import assert from 'node:assert/strict'
import test from 'node:test'

import { setFeaturePinned } from '../src/core/features/setFeaturePinned/setFeaturePinned'
import { readFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { sortFeaturesByStatus } from '../src/utils/features/featureSort/featureSort'

import { createTempRepository } from './helpers/fixtures'

test('pins a feature, sorts it first, and clears the pin', async () => {
  const fixture = await createTempRepository()
  try {
    const pinned = await setFeaturePinned({
      root: fixture.root,
      featureId: fixture.featureId,
      pinned: true,
    })
    assert.ok(pinned.pinnedAt)
    const state = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    assert.equal(state.state.pinnedAt, pinned.pinnedAt)
    const sorted = sortFeaturesByStatus([
      { id: 'ready', status: 'ready' },
      { id: 'review', status: 'review' },
      { id: 'pinned', status: 'draft', pinnedAt: pinned.pinnedAt },
    ])
    assert.equal(sorted[0].id, 'pinned')
    await setFeaturePinned({
      root: fixture.root,
      featureId: fixture.featureId,
      pinned: false,
    })
    const cleared = await readFeatureState({
      featureId: fixture.featureId,
      stateFile: fixture.stateFile,
    })
    assert.equal(cleared.state.pinnedAt, undefined)
  } finally {
    await fixture.cleanup()
  }
})
