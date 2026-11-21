import assert from 'node:assert/strict'
import test from 'node:test'

import type { FeatureDetailView } from '../src/core/presentation/buildFeatureViews/buildFeatureViews'
import { deriveSummaryState } from '../src/pages/FeatureDetailPage/tabs/utils/deriveSummaryState/deriveSummaryState'

function view(props: {
  statuses: { id: string; status: string; ready?: boolean }[]
  verified?: number
  approved?: boolean
}): FeatureDetailView {
  return {
    summary: { approval: { approved: props.approved ?? true, stale: false } },
    validation: { blocking: false },
    progress: { total: props.statuses.length, verified: props.verified ?? 0 },
    tasks: props.statuses.map((task) => ({
      task: { id: task.id, title: `Task ${task.id}` },
      effectiveStatus: task.status,
      ready: task.ready ?? false,
    })),
    feature: {
      discovery: {
        assumptions: [{ id: 'AS-01', impact: 'critical', status: 'unvalidated' }],
      },
    },
  } as unknown as FeatureDetailView
}

test('approved plan with ready work shows the next task and separate critical risk', () => {
  const summary = deriveSummaryState({
    detail: view({
      statuses: [
        { id: 'T-01', status: 'ready', ready: true },
        { id: 'T-02', status: 'todo' },
      ],
    }),
  })
  assert.equal(summary.status, 'Plan approved · Execution not started')
  assert.equal(summary.nextReadyTask?.task.id, 'T-01')
  assert.equal(summary.criticalAssumptions.length, 1)
})

test('in progress, blocked, and completed work have distinct status and no false ready action', () => {
  const inProgress = deriveSummaryState({
    detail: view({ statuses: [{ id: 'T-01', status: 'in_progress' }] }),
  })
  const blocked = deriveSummaryState({
    detail: view({ statuses: [{ id: 'T-01', status: 'blocked' }] }),
  })
  const completed = deriveSummaryState({
    detail: view({ statuses: [{ id: 'T-01', status: 'verified' }], verified: 1 }),
  })
  assert.equal(inProgress.status, 'Plan approved · Execution in progress')
  assert.equal(blocked.status, 'Plan approved · Execution blocked')
  assert.equal(blocked.blockedTaskCount, 1)
  assert.equal(completed.status, 'Plan approved · Verification complete')
  assert.equal(completed.nextReadyTask, undefined)
})
