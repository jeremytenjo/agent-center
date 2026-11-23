import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'

import { createFeatureDraft } from '../src/core/features/createFeatureDraft/createFeatureDraft'
import { discoverFeatures } from '../src/core/features/discoverFeatures/discoverFeatures'
import { loadFeatureBundle } from '../src/core/features/loadFeatureBundle/loadFeatureBundle'
import { removeFeature } from '../src/core/features/removeFeature/removeFeature'
import { readFeaturePlanDiff } from '../src/core/history/readFeaturePlanDiff/readFeaturePlanDiff'
import { resolveRepositoryRoot } from '../src/core/repositories/featureRepository/resolveRepositoryRoot/resolveRepositoryRoot'
import { resolveFeaturesRoot } from '../src/core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { featureDefinitionSchema } from '../src/schemas/feature.schema'
import {
  changedFeaturePaths,
  snapshotFeatureTree,
} from '../src/server/agents/featureWriteGuard/featureWriteGuard'

import { baseFeatureInput, writeProjectConfig } from './helpers/fixtures'

const execFileAsync = promisify(execFile)

const createRoot = async (): Promise<string> =>
  mkdtemp(join(tmpdir(), 'agent-center-features-path-'))

const writeFeature = async (props: {
  root: string
  featuresPath: string
  featureId: string
}): Promise<void> => {
  const feature = featureDefinitionSchema.parse(
    baseFeatureInput({ id: props.featureId, title: 'Custom path feature' }),
  )
  const directory = join(props.root, props.featuresPath, props.featureId)
  await mkdir(directory, { recursive: true })
  await writeFile(
    join(directory, 'feature.ts'),
    `import { defineFeature } from '@feature-manager/schemas/define'\n\nexport default defineFeature(${JSON.stringify(feature, null, 2)})\n`,
  )
}

test('a nested config resolves the features folder from the project root', async () => {
  const root = await createRoot()
  try {
    await mkdir(join(root, 'integrations', 'agent-center'), { recursive: true })
    await writeProjectConfig({
      root: join(root, 'integrations', 'agent-center'),
      source: `export default { features: { path: 'product/features' } }\n`,
    })
    await writeFeature({
      root,
      featuresPath: 'product/features',
      featureId: 'custom-feature',
    })
    const realRoot = await realpath(root)
    const resolved = await resolveFeaturesRoot({ root, refresh: true })
    assert.equal(resolved.featuresPath, 'product/features')
    assert.equal(resolved.featuresRoot, join(realRoot, 'product', 'features'))
    const discovered = await discoverFeatures({ root })
    assert.equal(discovered.diagnostics.length, 0)
    assert.deepEqual(
      discovered.features.map((feature) => feature.id),
      ['custom-feature'],
    )
    const bundle = await loadFeatureBundle({ root, featureId: 'custom-feature' })
    assert.equal(bundle.feature.id, 'custom-feature')
    assert.equal(
      bundle.featureDirectory,
      join(realRoot, 'product', 'features', 'custom-feature'),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('feature creation and removal stay inside the configured folder', async () => {
  const root = await createRoot()
  try {
    await writeProjectConfig({
      root,
      source: `export default { features: { path: 'product/features' } }\n`,
    })
    const realRoot = await realpath(root)
    const created = await createFeatureDraft({ root, title: 'Custom location' })
    assert.equal(
      created.featureDirectory,
      join(realRoot, 'product', 'features', created.featureId),
    )
    assert.ok(created.path.startsWith(join(realRoot, 'product', 'features')))
    await removeFeature({ root, featureId: created.featureId })
    assert.deepEqual(
      (await discoverFeatures({ root })).features.map((feature) => feature.id),
      [],
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the write guard snapshots the configured folder', async () => {
  const root = await createRoot()
  try {
    await writeProjectConfig({
      root,
      source: `export default { features: { path: 'product/features' } }\n`,
    })
    await writeFeature({
      root,
      featuresPath: 'product/features',
      featureId: 'guarded-feature',
    })
    const snapshot = await snapshotFeatureTree({ root })
    await writeFile(
      join(root, 'product', 'features', 'guarded-feature', 'new-file.ts'),
      'export const value = 1\n',
    )
    assert.deepEqual(await changedFeaturePaths({ root, snapshot }), [
      'product/features/guarded-feature/new-file.ts',
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('plan diffs use the configured folder', async () => {
  const root = await createRoot()
  try {
    await execFileAsync('git', ['init', '-q', root])
    await writeProjectConfig({
      root,
      source: `export default { features: { path: 'product/features' } }\n`,
    })
    await writeFeature({
      root,
      featuresPath: 'product/features',
      featureId: 'diff-feature',
    })
    await execFileAsync('git', ['-C', root, 'add', '.'])
    await execFileAsync('git', [
      '-C',
      root,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '-q',
      '-m',
      'initial',
    ])
    const featureFile = join(root, 'product', 'features', 'diff-feature', 'feature.ts')
    await writeFile(featureFile, `${await readFile(featureFile, 'utf8')}\n// changed\n`)
    const diff = await readFeaturePlanDiff({ root, featureId: 'diff-feature' })
    assert.match(diff.diff, /product\/features\/diff-feature\/feature\.ts/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('repository root detection accepts an integration directory without features/', async () => {
  const root = await createRoot()
  try {
    await mkdir(join(root, 'integrations', 'agent-center'), { recursive: true })
    const resolved = await resolveRepositoryRoot({
      cwd: join(root, 'integrations', 'agent-center'),
    })
    assert.equal(resolved.root, await realpath(root))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
