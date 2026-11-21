import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import {
  changedFeaturePaths,
  restoreFeatureTree,
  snapshotFeatureTree,
} from '../src/server/agents/featureWriteGuard/featureWriteGuard'
import { createTempRepository } from './helpers/fixtures'

function git(props: { root: string; args: string[] }): string {
  return execFileSync('git', ['-C', props.root, ...props.args], {
    encoding: 'utf8',
  }).trim()
}

const setup = async () => {
  const fixture = await createTempRepository()
  const root = fixture.root
  git({ root, args: ['init', '-b', 'main'] })
  git({ root, args: ['config', 'user.name', 'Test'] })
  git({ root, args: ['config', 'user.email', 'test@example.invalid'] })
  git({ root, args: ['add', '.'] })
  git({ root, args: ['commit', '-m', 'base'] })
  return { fixture, root }
}

test('detects and reverts tracked and untracked feature writes', async () => {
  const setupFixture = await setup()
  try {
    const snapshot = await snapshotFeatureTree({ root: setupFixture.root })
    const featurePath = join(
      setupFixture.root,
      'features',
      setupFixture.fixture.featureId,
      'feature.ts',
    )
    await writeFile(featurePath, '// tampered\n', 'utf8')
    await mkdir(join(setupFixture.root, 'features', 'invented'), { recursive: true })
    await writeFile(
      join(setupFixture.root, 'features', 'invented', 'feature.ts'),
      'export default {}\n',
      'utf8',
    )

    const changed = await changedFeaturePaths({ root: setupFixture.root, snapshot })
    assert.ok(
      changed.some((path) =>
        path.endsWith(`${setupFixture.fixture.featureId}/feature.ts`),
      ),
    )
    assert.ok(changed.some((path) => path.startsWith('features/invented/')))

    await restoreFeatureTree({ root: setupFixture.root, snapshot })
    assert.deepEqual(await changedFeaturePaths({ root: setupFixture.root, snapshot }), [])
    assert.doesNotMatch(await readFile(featurePath, 'utf8'), /tampered/)
    await assert.rejects(() =>
      readFile(join(setupFixture.root, 'features', 'invented', 'feature.ts')),
    )
    // The invented directory is removed too, not just its contents.
    await assert.rejects(() => readdir(join(setupFixture.root, 'features', 'invented')))
  } finally {
    await setupFixture.fixture.cleanup()
  }
})

test('an unshipped feature created before the turn survives and is restored', async () => {
  const setupFixture = await setup()
  try {
    // The app creates features that are not committed yet; a general agent turn
    // must never mistake them for its own writes.
    const featureDirectory = join(setupFixture.root, 'features', 'unshipped')
    const featurePath = join(featureDirectory, 'feature.ts')
    const original = 'export default { title: "Unshipped" }\n'
    await mkdir(featureDirectory, { recursive: true })
    await writeFile(featurePath, original, 'utf8')

    const snapshot = await snapshotFeatureTree({ root: setupFixture.root })
    await writeFile(featurePath, 'export default { title: "Rewritten" }\n', 'utf8')
    await writeFile(join(featureDirectory, 'extra.ts'), 'export default {}\n', 'utf8')
    await mkdir(join(featureDirectory, '.feature-manager'), { recursive: true })
    await writeFile(
      join(featureDirectory, '.feature-manager', 'state.json'),
      '{}\n',
      'utf8',
    )

    const changed = await changedFeaturePaths({ root: setupFixture.root, snapshot })
    assert.deepEqual(changed.sort(), [
      'features/unshipped/extra.ts',
      'features/unshipped/feature.ts',
    ])

    await restoreFeatureTree({ root: setupFixture.root, snapshot })
    assert.equal(await readFile(featurePath, 'utf8'), original)
    await assert.rejects(() => readFile(join(featureDirectory, 'extra.ts')))
    // App-owned runtime state is left alone.
    assert.equal(
      await readFile(join(featureDirectory, '.feature-manager', 'state.json'), 'utf8'),
      '{}\n',
    )
    assert.deepEqual(await changedFeaturePaths({ root: setupFixture.root, snapshot }), [])
  } finally {
    await setupFixture.fixture.cleanup()
  }
})

test('runtime state written by the app during a turn is left in place', async () => {
  const setupFixture = await setup()
  try {
    const snapshot = await snapshotFeatureTree({ root: setupFixture.root })
    const featureDirectory = join(
      setupFixture.root,
      'features',
      setupFixture.fixture.featureId,
    )
    // The app writes execution state while a general turn runs; it is not the agent's write.
    await writeFile(
      join(featureDirectory, '.feature-manager', 'state.json'),
      '{ "revision": 2 }\n',
      'utf8',
    )
    await mkdir(join(featureDirectory, '.feature-manager', 'agents'), { recursive: true })
    await writeFile(
      join(featureDirectory, '.feature-manager', 'agents', 'agent-1.json'),
      '[]\n',
      'utf8',
    )

    assert.deepEqual(await changedFeaturePaths({ root: setupFixture.root, snapshot }), [])
    await restoreFeatureTree({ root: setupFixture.root, snapshot })
    assert.equal(
      await readFile(join(featureDirectory, '.feature-manager', 'state.json'), 'utf8'),
      '{ "revision": 2 }\n',
    )
    assert.equal(
      await readFile(
        join(featureDirectory, '.feature-manager', 'agents', 'agent-1.json'),
        'utf8',
      ),
      '[]\n',
    )
  } finally {
    await setupFixture.fixture.cleanup()
  }
})

test('ordinary writes outside features are untouched', async () => {
  const setupFixture = await setup()
  try {
    const snapshot = await snapshotFeatureTree({ root: setupFixture.root })
    await writeFile(join(setupFixture.root, 'app.txt'), 'general work\n', 'utf8')
    assert.deepEqual(await changedFeaturePaths({ root: setupFixture.root, snapshot }), [])
    await restoreFeatureTree({ root: setupFixture.root, snapshot })
    assert.equal(
      await readFile(join(setupFixture.root, 'app.txt'), 'utf8'),
      'general work\n',
    )
    await rm(join(setupFixture.root, 'app.txt'))
  } finally {
    await setupFixture.fixture.cleanup()
  }
})
