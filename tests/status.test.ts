import assert from 'node:assert/strict'
import test from 'node:test'

import { runCli } from '../src/cli/runCli/runCli'

import { createTempRepository } from './helpers/fixtures'

type StatusBody = {
  status: {
    totals: {
      features: number
      needsAttention: number
      invalid: number
      verifiedTasks: number
      totalTasks: number
    }
    needsAttention: { featureId: string; reasons: { code: string }[] }[]
    clear: { featureId: string; verifiedTasks: number; totalTasks: number }[]
    invalid: { featureId: string }[]
  }
}

test('status reports an approved feature with no attention items as clear', async () => {
  const fixture = await createTempRepository()
  try {
    const result = await runCli({
      argv: ['status', '--json', '--root', fixture.root],
      cwd: fixture.root,
    })
    assert.equal(result.exitCode, 0)
    const body = JSON.parse(result.stdout) as StatusBody

    assert.equal(body.status.totals.features, 1)
    assert.equal(body.status.totals.needsAttention, 0)
    assert.equal(body.status.needsAttention.length, 0)
    assert.equal(body.status.clear.length, 1)
    assert.equal(body.status.clear[0].featureId, fixture.featureId)
    assert.equal(body.status.clear[0].totalTasks, 1)
  } finally {
    await fixture.cleanup()
  }
})

test('status reports an unapproved plan as needing attention', async () => {
  const fixture = await createTempRepository({ approved: false })
  try {
    const result = await runCli({
      argv: ['status', '--json', '--root', fixture.root],
      cwd: fixture.root,
    })
    assert.equal(result.exitCode, 0)
    const body = JSON.parse(result.stdout) as StatusBody

    assert.equal(body.status.totals.needsAttention, 1)
    assert.equal(body.status.needsAttention[0].featureId, fixture.featureId)
    assert.ok(
      body.status.needsAttention[0].reasons.some(
        (reason) => reason.code === 'PLAN_NOT_APPROVED',
      ),
    )
  } finally {
    await fixture.cleanup()
  }
})

test('status human output groups attention and clear features', async () => {
  const fixture = await createTempRepository({ approved: false })
  try {
    const result = await runCli({
      argv: ['status', '--root', fixture.root],
      cwd: fixture.root,
    })
    assert.equal(result.exitCode, 0)
    assert.match(result.stdout, /Feature Manager status/)
    assert.match(result.stdout, /Needs attention/)
    assert.match(result.stdout, /Plan has not been approved by a human\./)
  } finally {
    await fixture.cleanup()
  }
})
