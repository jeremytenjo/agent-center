import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { archiveFeature } from '../src/core/features/archiveFeature/archiveFeature'
import { unarchiveFeature } from '../src/core/features/unarchiveFeature/unarchiveFeature'
import { mutateFeatureState } from '../src/core/repositories/stateRepository/stateRepository'
import { verifyTask } from '../src/core/tasks/verifyTask/verifyTask'
import { reopenTask } from '../src/core/tasks/taskLifecycle/taskReview/taskReview'
import { claimTask } from '../src/core/tasks/taskLifecycle/taskClaims/taskClaims'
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
  await archiveFeature({
    root,
    featureId: fixture.featureId,
    by: 'owner',
    reason: 'Ship it.',
  })
  return { fixture, root }
}

const isArchivedRefusal = (error: unknown): boolean =>
  /archived and read-only/.test((error as Error).message)

test('every task mutation refuses an archived feature and changes nothing', async () => {
  const setupFixture = await setup()
  try {
    const before = (
      await import('../src/core/repositories/stateRepository/stateRepository')
    ).readFeatureState
    const { state: beforeState } = await before({
      featureId: setupFixture.fixture.featureId,
      stateFile: setupFixture.fixture.stateFile,
    })
    await assert.rejects(
      () =>
        claimTask({
          feature: setupFixture.fixture.feature,
          stateFile: setupFixture.fixture.stateFile,
          planVersion: setupFixture.fixture.planVersion,
          taskId: 'T-01',
          agent: 'implementer',
          session: 's1',
          root: setupFixture.root,
        }),
      isArchivedRefusal,
    )
    await assert.rejects(
      () =>
        reopenTask({
          feature: setupFixture.fixture.feature,
          stateFile: setupFixture.fixture.stateFile,
          taskId: 'T-01',
          actor: 'owner',
          reason: 'More work.',
        }),
      isArchivedRefusal,
    )
    await assert.rejects(
      () =>
        verifyTask({
          feature: setupFixture.fixture.feature,
          stateFile: setupFixture.fixture.stateFile,
          planVersion: setupFixture.fixture.planVersion,
          taskId: 'T-01',
          reviewer: 'reviewer',
          root: setupFixture.root,
        }),
      isArchivedRefusal,
    )
    const { state: afterState } = await before({
      featureId: setupFixture.fixture.featureId,
      stateFile: setupFixture.fixture.stateFile,
    })
    assert.deepEqual(
      afterState.tasks['T-01'],
      beforeState.tasks['T-01'],
      'no mutation changed the task',
    )
    assert.equal(afterState.archive?.archivedAt, beforeState.archive?.archivedAt)
  } finally {
    await setupFixture.fixture.cleanup()
  }
})

test('unarchive is the only mutation that succeeds and it restores writability', async () => {
  const setupFixture = await setup()
  try {
    await unarchiveFeature({
      root: setupFixture.root,
      featureId: setupFixture.fixture.featureId,
      by: 'owner',
      reason: 'Follow-up bug.',
    })
    const reopened = await reopenTask({
      feature: setupFixture.fixture.feature,
      stateFile: setupFixture.fixture.stateFile,
      taskId: 'T-01',
      actor: 'owner',
      reason: 'Follow-up bug.',
    })
    assert.equal(reopened.taskState.status, 'changes_required')
  } finally {
    await setupFixture.fixture.cleanup()
  }
})
