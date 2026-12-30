import assert from 'node:assert/strict'
import test from 'node:test'

import { nextCronRun } from '../src/modules/jobs/core/nextCronRun/nextCronRun'
import { scheduleTimeZoneNote } from '../src/modules/scheduledAgents/core/scheduledAgentGuidance/scheduledAgentGuidance'
import { planScheduledAgent } from '../src/modules/scheduledAgents/core/scheduledAgentSchedule/scheduledAgentSchedule'

/** Runs `run` with the process in another time zone, as a Mac set to it would be. */
function inTimeZone(zone: string, run: () => void): void {
  const previous = process.env.TZ
  process.env.TZ = zone
  try {
    run()
  } finally {
    if (previous === undefined) delete process.env.TZ
    else process.env.TZ = previous
  }
}

test('a Scheduled agent fires at the Mac’s local time, not UTC', () => {
  inTimeZone('America/Toronto', () => {
    const after = new Date('2027-01-04T12:00:00Z')
    assert.equal(
      nextCronRun({ cron: '0 9 * * *', after }).at?.toISOString(),
      '2027-01-04T14:00:00.000Z',
    )
    const { step } = planScheduledAgent({
      id: 'daily',
      schedule: { title: 'Daily at 9:00', cron: '0 9 * * *' },
      writtenAt: '2027-01-04T13:00:00Z',
      state: { schemaVersion: 1, agents: {}, runs: [] },
      now: new Date('2027-01-04T14:05:00Z'),
    })
    assert.deepEqual(step, {
      kind: 'fire',
      id: 'daily',
      dueAt: '2027-01-04T14:00:00.000Z',
    })
  })
  inTimeZone('Asia/Tokyo', () => {
    assert.equal(
      nextCronRun({
        cron: '0 9 * * *',
        after: new Date('2027-01-04T12:00:00Z'),
      }).at?.toISOString(),
      '2027-01-05T00:00:00.000Z',
    )
  })
})

test('setup is told the Mac’s time zone so it never writes UTC cron', () => {
  inTimeZone('America/Toronto', () => {
    const { note } = scheduleTimeZoneNote({ now: new Date('2027-01-04T12:00:00Z') })
    assert.match(note, /America\/Toronto \(GMT-5 now\)/)
    assert.match(note, /never UTC/)
  })
})

test('every Scheduled conversation may edit any Scheduled agent when asked', async () => {
  const { mkdtemp } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { scheduledAgentGuidance } =
    await import('../src/modules/scheduledAgents/core/scheduledAgentGuidance/scheduledAgentGuidance')
  const root = await mkdtemp(join(tmpdir(), 'scheduled-guidance-'))
  const { guidance } = await scheduledAgentGuidance({
    root,
    typeId: 'scheduled',
    conversationId: 'run-1',
    subject: { kind: 'scheduled', agentId: 'nightly', purpose: 'run' },
  })
  assert.match(guidance ?? '', /scheduled-agents\/<name>\//)
  assert.match(guidance ?? '', /may change any of them/)
})
