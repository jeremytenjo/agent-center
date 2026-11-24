import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { trackTerminalProcess } from '../src/server/terminalPlugin/processActivity/processActivity'

test('marks a foreground command as long running once it persists', () => {
  const started = trackTerminalProcess({ title: 'npm run dev', now: 1000 })
  assert.deepEqual(started, {
    activity: { title: 'npm run dev', startedAt: 1000, longRunning: false },
    changed: true,
  })
  const waiting = trackTerminalProcess({
    previous: started.activity,
    title: 'npm run dev',
    now: 2600,
  })
  assert.equal(waiting.activity.longRunning, false)
  assert.equal(waiting.changed, false)
  const running = trackTerminalProcess({
    previous: waiting.activity,
    title: 'npm run dev',
    now: 3000,
  })
  assert.equal(running.activity.longRunning, true)
  assert.equal(running.changed, true)
})

test('does not count editors, pagers, or monitors as running work', () => {
  const started = trackTerminalProcess({ title: 'vim feature.ts', now: 1000 })
  assert.equal(started.activity.longRunning, false)
  const later = trackTerminalProcess({
    previous: started.activity,
    title: 'vim feature.ts',
    now: 60_000,
  })
  assert.equal(later.activity.longRunning, false)
  assert.equal(later.changed, false)
})

test('resets the long-running clock when the foreground command changes', () => {
  const vite = trackTerminalProcess({
    previous: { title: 'npm run dev', startedAt: 1000, longRunning: true },
    title: 'vite',
    now: 2500,
  })
  assert.deepEqual(vite.activity, {
    title: 'vite',
    startedAt: 2500,
    longRunning: false,
  })
  assert.equal(vite.changed, true)
})

test('clearing the foreground command stops counting the terminal', () => {
  const cleared = trackTerminalProcess({
    previous: { title: 'npm run dev', startedAt: 1000, longRunning: true },
    title: null,
    now: 4000,
  })
  assert.deepEqual(cleared, {
    activity: { title: null, longRunning: false },
    changed: true,
  })
  const idle = trackTerminalProcess({
    previous: cleared.activity,
    title: null,
    now: 6000,
  })
  assert.equal(idle.changed, false)
})

test('does not report unchanged idle terminals', () => {
  const idle = trackTerminalProcess({ title: null, now: 1000 })
  assert.equal(idle.changed, false)
})
