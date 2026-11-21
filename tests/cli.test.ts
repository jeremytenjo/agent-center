import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { runCli } from '../src/cli/runCli/runCli'
import { recordEvaluation } from '../src/core/evaluation/recordEvaluation/recordEvaluation'

import { createTempRepository } from './helpers/fixtures'

function parseJson(stdout: string): unknown {
  return JSON.parse(stdout)
}

test('CLI returns stable JSON for read commands', async () => {
  const fixture = await createTempRepository()
  try {
    const list = await runCli({
      argv: ['feature', 'list', '--json', '--root', fixture.root],
      cwd: fixture.root,
    })
    assert.equal(list.exitCode, 0)
    const listBody = parseJson(list.stdout) as { features: { id: string }[] }
    assert.equal(listBody.features[0].id, fixture.featureId)

    const validate = await runCli({
      argv: ['feature', 'validate', fixture.featureId, '--json', '--root', fixture.root],
      cwd: fixture.root,
    })
    assert.equal(validate.exitCode, 0)
    const validateBody = parseJson(validate.stdout) as {
      approved: boolean
      errors: unknown[]
      warnings: unknown[]
    }
    assert.equal(validateBody.approved, true)
    assert.equal(validateBody.errors.length, 0)
    assert.equal(validateBody.warnings.length, 0)

    const ready = await runCli({
      argv: ['task', 'ready', fixture.featureId, '--json', '--root', fixture.root],
      cwd: fixture.root,
    })
    assert.equal(ready.exitCode, 0)
    const readyBody = parseJson(ready.stdout) as { ready: { id: string }[] }
    assert.equal(readyBody.ready[0].id, 'T-01')

    const context = await runCli({
      argv: [
        'context',
        'T-01',
        '--feature',
        fixture.featureId,
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(context.exitCode, 0)
    const contextBody = parseJson(context.stdout) as { context: { task: { id: string } } }
    assert.equal(contextBody.context.task.id, 'T-01')
  } finally {
    await fixture.cleanup()
  }
})

test('CLI claims, completes, and reports lifecycle conflicts with nonzero exits', async () => {
  const fixture = await createTempRepository()
  try {
    const claim = await runCli({
      argv: [
        'task',
        'claim',
        'T-01',
        '--feature',
        fixture.featureId,
        '--agent',
        'codex',
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(claim.exitCode, 0)
    const claimBody = parseJson(claim.stdout) as { status: string; session: string }
    assert.equal(claimBody.status, 'in_progress')
    assert.ok(claimBody.session)

    const secondClaim = await runCli({
      argv: [
        'task',
        'claim',
        'T-01',
        '--feature',
        fixture.featureId,
        '--agent',
        'other',
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(secondClaim.exitCode, 5)
    const errorBody = parseJson(secondClaim.stdout) as { error: { code: string } }
    assert.equal(errorBody.error.code, 'E_TASK_CLAIMED')

    const complete = await runCli({
      argv: [
        'task',
        'complete',
        'T-01',
        '--feature',
        fixture.featureId,
        '--agent',
        'codex',
        '--session',
        claimBody.session,
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(complete.exitCode, 0)
    const completeBody = parseJson(complete.stdout) as { status: string }
    assert.equal(completeBody.status, 'implemented')

    const invalid = await runCli({
      argv: [
        'task',
        'complete',
        'T-01',
        '--feature',
        fixture.featureId,
        '--agent',
        'codex',
        '--session',
        claimBody.session,
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(invalid.exitCode, 5)
  } finally {
    await fixture.cleanup()
  }
})

test('CLI approval requires explicit human confirmation', async () => {
  const fixture = await createTempRepository({ approved: false })
  try {
    const result = await runCli({
      argv: [
        'feature',
        'approve',
        fixture.featureId,
        '--by',
        'Human',
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(result.exitCode, 2)
    const body = parseJson(result.stdout) as { error: { code: string; message: string } }
    assert.equal(body.error.code, 'E_INVALID_ARGUMENTS')
    assert.match(body.error.message, /confirm-human/)
  } finally {
    await fixture.cleanup()
  }
})

test('CLI approves plan sections without the UI', async () => {
  const fixture = await createTempRepository({ approved: false })
  try {
    const denied = await runCli({
      argv: [
        'feature',
        'section-approve',
        fixture.featureId,
        '--by',
        'Human',
        '--section',
        'all',
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(denied.exitCode, 2)
    const deniedBody = parseJson(denied.stdout) as { error: { message: string } }
    assert.match(deniedBody.error.message, /confirm-human/)

    const all = await runCli({
      argv: [
        'feature',
        'section-approve',
        fixture.featureId,
        '--by',
        'Human',
        '--section',
        'all',
        '--confirm-human',
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(all.exitCode, 0)
    const allBody = parseJson(all.stdout) as {
      planVersion: string
      approvals: { section: string; approvedBy: string; planVersion: string }[]
    }
    assert.equal(allBody.planVersion, fixture.planVersion)
    assert.deepEqual(
      allBody.approvals.map((approval) => approval.section),
      ['summary', 'flow', 'architecture', 'tasks', 'evals'],
    )
    assert.ok(allBody.approvals.every((approval) => approval.approvedBy === 'Human'))
    assert.ok(
      allBody.approvals.every((approval) => approval.planVersion === fixture.planVersion),
    )

    const subset = await runCli({
      argv: [
        'feature',
        'section-approve',
        fixture.featureId,
        '--by',
        'Human',
        '--section',
        'summary,tasks',
        '--confirm-human',
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(subset.exitCode, 0)
    const subsetBody = parseJson(subset.stdout) as { approvals: { section: string }[] }
    assert.deepEqual(
      subsetBody.approvals.map((approval) => approval.section),
      ['summary', 'tasks'],
    )

    const unknown = await runCli({
      argv: [
        'feature',
        'section-approve',
        fixture.featureId,
        '--by',
        'Human',
        '--section',
        'bogus',
        '--confirm-human',
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(unknown.exitCode, 2)
    const unknownBody = parseJson(unknown.stdout) as { error: { message: string } }
    assert.match(unknownBody.error.message, /Unknown section/)

    const state = JSON.parse(await readFile(fixture.stateFile, 'utf8')) as {
      sectionApprovals: { section: string }[]
    }
    assert.deepEqual(state.sectionApprovals.map((approval) => approval.section).sort(), [
      'architecture',
      'evals',
      'flow',
      'summary',
      'tasks',
    ])
  } finally {
    await fixture.cleanup()
  }
})

test('CLI returns not-found and usage errors with stable codes', async () => {
  const fixture = await createTempRepository()
  try {
    const missing = await runCli({
      argv: ['feature', 'show', 'missing-feature', '--json', '--root', fixture.root],
      cwd: fixture.root,
    })
    assert.equal(missing.exitCode, 3)
    const missingBody = parseJson(missing.stdout) as { error: { code: string } }
    assert.equal(missingBody.error.code, 'E_FEATURE_NOT_FOUND')

    const usage = await runCli({
      argv: ['unknown', 'command', '--json', '--root', fixture.root],
      cwd: fixture.root,
    })
    assert.equal(usage.exitCode, 2)
  } finally {
    await fixture.cleanup()
  }
})

test('CLI promotes a failing run into a regression case', async () => {
  const fixture = await createTempRepository()
  try {
    const run = await recordEvaluation({
      feature: fixture.feature,
      stateFile: fixture.stateFile,
      planVersion: fixture.planVersion,
      evaluationId: 'E-01',
      result: 'fail',
      evaluatedBy: 'reviewer',
    })
    const result = await runCli({
      argv: [
        'eval',
        'promote',
        fixture.featureId,
        run.run.runId,
        '--by',
        'reviewer',
        '--command',
        'npm run test:feature -- sample-feature',
        '--case-id',
        'RG-07',
        '--json',
        '--root',
        fixture.root,
      ],
      cwd: fixture.root,
    })
    assert.equal(result.exitCode, 0)
    const body = parseJson(result.stdout) as {
      regressionCase: { caseId: string; sourceRunId: string; observedResult: string }
    }
    assert.equal(body.regressionCase.caseId, 'RG-07')
    assert.equal(body.regressionCase.sourceRunId, run.run.runId)
    assert.equal(body.regressionCase.observedResult, 'fail')
  } finally {
    await fixture.cleanup()
  }
})

test('CLI help does not require a repository root', async () => {
  const help = await runCli({ argv: ['--help'], cwd: '/tmp' })
  assert.equal(help.exitCode, 0)
  assert.match(help.stdout, /Feature Manager CLI/)
  assert.match(help.stdout, /task claim/)
})
