import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createFeatureDraft } from '../src/core/features/createFeatureDraft/createFeatureDraft'
import { renameFeature } from '../src/core/features/renameFeature/renameFeature'
import { loadFeatureBundle } from '../src/core/features/loadFeatureBundle/loadFeatureBundle'

test('creates a provisional title from the brief and renames it without touching the rest', async () => {
  const root = await mkdtemp(join(tmpdir(), 'fm-rename-feature-'))
  await mkdir(join(root, 'features'), { recursive: true })
  try {
    const created = await createFeatureDraft({
      root,
      brief:
        'Read the owner Gmail inbox and notify their iPhone about new email. Keep it in sync.',
      description: 'Read the owner Gmail inbox.',
    })
    assert.equal(
      created.featureId,
      'read-the-owner-gmail-inbox-and-notify-their-iphone-about-new',
    )
    assert.equal(
      created.feature.title,
      'Read the owner Gmail inbox and notify their iPhone about new email',
    )

    const before = await loadFeatureBundle({ root, featureId: created.featureId })
    const renamed = await renameFeature({
      root,
      featureId: created.featureId,
      title: 'Personal Gmail inbox and iPhone alerts',
    })
    assert.equal(renamed.title, 'Personal Gmail inbox and iPhone alerts')
    assert.notEqual(renamed.planVersion, before.planVersion)
    assert.ok(renamed.changedSections.includes('Title and description'))

    const after = await loadFeatureBundle({ root, featureId: created.featureId })
    assert.equal(after.feature.title, 'Personal Gmail inbox and iPhone alerts')
    assert.equal(after.feature.description, 'Read the owner Gmail inbox.')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
