import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createFeatureDraft } from '../src/core/features/createFeatureDraft/createFeatureDraft'
import { loadFeatureBundle } from '../src/core/features/loadFeatureBundle/loadFeatureBundle'
import { listFeatures } from '../src/core/features/listFeatures/listFeatures'

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'ac-create-feature-'))
  await mkdir(join(root, 'features'), { recursive: true })
  return root
}

test('creates a loadable draft feature from a title and brief', async () => {
  const root = await tempRoot()
  try {
    const created = await createFeatureDraft({
      root,
      title: 'Personal Gmail inbox and iPhone alerts',
      brief:
        'Read the owner Gmail inbox and notify their iPhone about new email. Then deliver a push.',
    })
    assert.equal(created.featureId, 'personal-gmail-inbox-and-iphone-alerts')
    const bundle = await loadFeatureBundle({ root, featureId: created.featureId })
    assert.equal(bundle.feature.status, 'draft')
    assert.equal(bundle.feature.id, created.featureId)
    assert.match(bundle.feature.discovery.problem, /notify their iPhone/)
    assert.equal(
      bundle.feature.description,
      'Read the owner Gmail inbox and notify their iPhone about new email.',
    )
    const source = await readFile(created.path, 'utf8')
    assert.match(source, /defineFeature\(/)
    const listed = await listFeatures({ root })
    assert.equal(listed.features[0]?.id, created.featureId)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('allocates a unique id when the title collides and rejects an unknown id', async () => {
  const root = await tempRoot()
  try {
    const first = await createFeatureDraft({ root, title: 'Account center' })
    const second = await createFeatureDraft({ root, title: 'Account center' })
    assert.equal(first.featureId, 'account-center')
    assert.equal(second.featureId, 'account-center-2')
    await assert.rejects(
      createFeatureDraft({ root, title: 'Account center', id: 'Not Kebab' }),
      /kebab-case/,
    )
    await assert.rejects(
      createFeatureDraft({ root, title: 'Account center', id: 'account-center' }),
      /already exists/,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
