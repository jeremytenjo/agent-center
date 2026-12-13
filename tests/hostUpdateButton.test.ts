import assert from 'node:assert/strict'
import test from 'node:test'

import { titleBarUpdate } from '../src/components/HostUpdateButton/HostUpdateButton'
import type { HostView } from '../src/components/PreviewWorkspace/NativePreview'

const snapshot = (commit: string) => ({
  commit,
  path: `/data/host/${commit.slice(0, 12)}`,
  createdAt: '2026-12-13T00:00:00.000Z',
})
const view = (
  change: Partial<Extract<HostView, { available: true }>> = {},
): HostView => ({
  available: true,
  build: 'everyday',
  repo: '/Users/me/Dev/agent-center',
  runningFromSnapshot: true,
  isHostProject: false,
  current: snapshot('aaaaaaaaaaaaaaaa'),
  previous: null,
  latestCommit: 'bbbbbbbbbbbbbbbb',
  behind: 2,
  updateAvailable: true,
  ...change,
})

test('an outdated Agent Center offers Update in any project', () => {
  const update = titleBarUpdate(view())
  assert.ok(update.visible)
  assert.equal(update.label, 'Update')
  assert.equal(update.canUpdate, true)
  assert.match(
    update.title,
    /runs aaaaaaa; local main, which Agent Center Preview runs, is at bbbbbbb/,
  )
})

test('Update stays hidden when there is nothing to update or it is offered elsewhere', () => {
  assert.deepEqual(titleBarUpdate(undefined), { visible: false })
  assert.deepEqual(
    titleBarUpdate({
      available: false,
      isHostProject: false,
      runningFromSnapshot: false,
    }),
    { visible: false },
  )
  assert.deepEqual(titleBarUpdate(view({ updateAvailable: false, behind: 0 })), {
    visible: false,
  })
  // The Agent Center project already has its update controls.
  assert.deepEqual(titleBarUpdate(view({ isHostProject: true })), { visible: false })
  // Running from source there is no snapshot to update.
  assert.deepEqual(titleBarUpdate(view({ current: null })), { visible: false })
})

test('a running update keeps the button in place, disabled', () => {
  const preparing = titleBarUpdate(view({ preparing: true }))
  assert.ok(preparing.visible)
  assert.equal(preparing.label, 'Updating…')
  assert.equal(preparing.canUpdate, false)

  const waiting = titleBarUpdate(
    view({
      updateAvailable: false,
      restartPending: true,
      update: { phase: 'waiting', reason: 'An agent is running.' },
    }),
  )
  assert.ok(waiting.visible)
  assert.equal(waiting.label, 'Restarts when agents finish')
  // Promoted from Agent Center Preview, it waits for the person to click Update.
  const ready = titleBarUpdate(view({ updateAvailable: false, restartPending: true }))
  assert.ok(ready.visible)
  assert.equal(ready.label, 'Update')
  assert.equal(ready.canUpdate, true)
  assert.match(ready.title, /aaaaaaa is ready\. Updating restarts Agent Center/)
  assert.equal(waiting.canUpdate, false)
  assert.match(waiting.title, /^An agent is running\./)
})

test('Agent Center Preview offers Promote while Agent Center is behind main', () => {
  const promote = titleBarUpdate(view({ build: 'dev', runningFromSnapshot: false }))
  assert.ok(promote.visible)
  assert.equal(promote.label, 'Promote')
  assert.equal(promote.canUpdate, true)
  assert.equal(promote.busyLabel, 'Promoting…')
  assert.match(promote.title, /runs aaaaaaa; local main is at bbbbbbb/)

  const promoting = titleBarUpdate(view({ build: 'dev', preparing: true }))
  assert.ok(promoting.visible)
  assert.equal(promoting.label, 'Promoting…')
  assert.equal(promoting.canUpdate, false)

  // Up to date, Preview keeps the button, disabled.
  const promoted = titleBarUpdate(
    view({
      build: 'dev',
      updateAvailable: false,
      behind: 0,
      latestCommit: 'aaaaaaaaaaaaaaaa',
    }),
  )
  assert.ok(promoted.visible)
  assert.equal(promoted.label, 'Promoted')
  assert.equal(promoted.upToDate, true)
  assert.equal(promoted.canUpdate, false)
  assert.match(promoted.title, /runs aaaaaaa, the latest local main/)

  // With no Agent Center build yet, Promote creates one.
  const create = titleBarUpdate(view({ build: 'dev', current: null }))
  assert.ok(create.visible)
  assert.equal(create.label, 'Promote')
  assert.equal(create.canUpdate, true)
  assert.deepEqual(titleBarUpdate(view({ build: 'dev', isHostProject: true })), {
    visible: false,
  })
})
