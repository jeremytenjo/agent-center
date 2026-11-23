import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import test from 'node:test'

import { FeatureManagerError } from '../src/core/errors/FeatureManagerError'
import { removeFeature } from '../src/core/features/removeFeature/removeFeature'
import { inspectFeatureRemoval } from '../src/core/features/inspectFeatureRemoval/inspectFeatureRemoval'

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

test('reviews and removes feature branches and dirty worktrees while preserving other branches', async () => {
  const fixture = await createTempRepository()
  const git = (args: string[]) =>
    execFileSync('git', ['-C', fixture.root, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  try {
    git(['init', '-b', 'main'])
    git([
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '--allow-empty',
      '-m',
      'initial',
    ])
    const branch = `fm/${fixture.featureId}/feature`
    const worktree = join(fixture.root, 'feature-checkout')
    git(['worktree', 'add', '-b', branch, worktree])
    await writeFile(join(worktree, 'feature.txt'), 'committed')
    execFileSync('git', ['-C', worktree, 'add', 'feature.txt'])
    execFileSync(
      'git',
      [
        '-C',
        worktree,
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '-m',
        'feature change',
      ],
      { stdio: 'ignore' },
    )
    await writeFile(join(worktree, 'feature.txt'), 'unsaved')
    git(['branch', 'unrelated'])
    const preview = await inspectFeatureRemoval({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    assert.equal(preview.branches[0]?.name, branch)
    assert.match(preview.branches[0]?.unmergedCommits?.[0] ?? '', /feature change/)
    assert.match(preview.worktrees[0]?.changes[0] ?? '', /feature.txt/)
    await writeFile(join(worktree, 'another.txt'), 'new')
    await assert.rejects(
      () =>
        removeFeature({
          root: fixture.root,
          featureId: fixture.featureId,
          expectedRevision: preview.revision,
        }),
      /changed/,
    )
    const current = await inspectFeatureRemoval({
      root: fixture.root,
      featureId: fixture.featureId,
    })
    await removeFeature({
      root: fixture.root,
      featureId: fixture.featureId,
      expectedRevision: current.revision,
    })
    assert.equal(await stat(worktree).catch(() => null), null)
    assert.throws(() => git(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]))
    git(['show-ref', '--verify', '--quiet', 'refs/heads/unrelated'])
  } finally {
    await fixture.cleanup()
  }
})
