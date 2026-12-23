import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { createFeatureAgent } from '../src/core/agents/featureAgents/featureAgents'
import { readFeatureAgents } from '../src/core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { archiveFeature } from '../src/core/features/archiveFeature/archiveFeature'
import { unarchiveFeature } from '../src/core/features/unarchiveFeature/unarchiveFeature'
import { loadFeatureBundle } from '../src/core/features/loadFeatureBundle/loadFeatureBundle'
import { listFeatures } from '../src/core/features/listFeatures/listFeatures'
import { mutateFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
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
  const merge = (): void => {
    git({ root, args: ['checkout', 'main'] })
    git({ root, args: ['merge', '--ff-only', 'work'] })
  }
  return { fixture, root, revision, merge }
}

test('archives only a merged feature and records who, when, and why', async () => {
  const setupFixture = await setup()
  try {
    const view = await createFeatureAgent({
      root: setupFixture.root,
      featureId: setupFixture.fixture.featureId,
      input: { name: 'Agent 1' },
    })
    const agentId = view.agents.at(-1)!.id
    await assert.rejects(
      () =>
        archiveFeature({
          root: setupFixture.root,
          featureId: setupFixture.fixture.featureId,
          by: 'owner',
          reason: 'Ship it.',
        }),
      (error: unknown) => /not been merged/.test((error as Error).message),
    )
    setupFixture.merge()
    const archived = await archiveFeature({
      root: setupFixture.root,
      featureId: setupFixture.fixture.featureId,
      by: 'owner',
      reason: 'Ship it.',
    })
    assert.equal(archived.status, 'archived')
    assert.ok(archived.state.archive?.archivedAt)
    assert.equal(archived.state.archive?.archivedBy, 'owner')
    assert.deepEqual(
      archived.state.archive?.events.map((event) => event.action),
      ['archived'],
    )
    const bundle = await loadFeatureBundle({
      root: setupFixture.root,
      featureId: setupFixture.fixture.featureId,
    })
    const agent = readFeatureAgents({ state: bundle.state }).agents.find(
      (candidate) => candidate.id === agentId,
    )
    assert.ok(agent?.archivedAt, 'archiving settles the feature agents')

    const { loadFeatureDetail } =
      await import('../src/core/features/loadFeatureDetail/loadFeatureDetail')
    const loaded = await loadFeatureDetail({
      root: setupFixture.root,
      featureId: setupFixture.fixture.featureId,
      includeRepository: false,
    })
    assert.equal(loaded.detail.summary.status, 'archived')

    const hidden = await listFeatures({ root: setupFixture.root })
    assert.equal(
      hidden.features.some((feature) => feature.id === setupFixture.fixture.featureId),
      false,
    )
    const included = await listFeatures({
      root: setupFixture.root,
      includeArchived: true,
    })
    assert.equal(
      included.features.find((feature) => feature.id === setupFixture.fixture.featureId)
        ?.status,
      'archived',
    )

    await assert.rejects(
      () =>
        archiveFeature({
          root: setupFixture.root,
          featureId: setupFixture.fixture.featureId,
          by: 'owner',
          reason: 'Again.',
        }),
      (error: unknown) => /already archived/.test((error as Error).message),
    )
  } finally {
    await setupFixture.fixture.cleanup()
  }
})

test('unarchive requires a human and a reason and restores the derived status', async () => {
  const setupFixture = await setup()
  try {
    setupFixture.merge()
    const before = await listFeatures({ root: setupFixture.root })
    await archiveFeature({
      root: setupFixture.root,
      featureId: setupFixture.fixture.featureId,
      by: 'owner',
      reason: 'Ship it.',
    })
    await assert.rejects(
      () =>
        unarchiveFeature({
          root: setupFixture.root,
          featureId: setupFixture.fixture.featureId,
          by: 'owner',
          reason: '   ',
        }),
      (error: unknown) => /reason is required/.test((error as Error).message),
    )
    const restored = await unarchiveFeature({
      root: setupFixture.root,
      featureId: setupFixture.fixture.featureId,
      by: 'owner',
      reason: 'A follow-up bug.',
    })
    assert.equal(restored.state.archive?.archivedAt, undefined)
    assert.deepEqual(
      restored.state.archive?.events.map((event) => event.action),
      ['archived', 'unarchived'],
    )
    const listed = await listFeatures({ root: setupFixture.root })
    assert.equal(
      listed.features.find((feature) => feature.id === setupFixture.fixture.featureId)
        ?.status,
      before.features.find((feature) => feature.id === setupFixture.fixture.featureId)
        ?.status,
      'unarchive restores the previously derived status',
    )
    await assert.rejects(
      () =>
        unarchiveFeature({
          root: setupFixture.root,
          featureId: setupFixture.fixture.featureId,
          by: 'owner',
          reason: 'Again.',
        }),
      (error: unknown) => /is not archived/.test((error as Error).message),
    )
  } finally {
    await setupFixture.fixture.cleanup()
  }
})
