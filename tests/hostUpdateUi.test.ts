import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { hostUpdateSummary } from '../src/components/HostUpdateControls/HostUpdateControls'
import type { HostView } from '../src/components/PreviewWorkspace/NativePreview'
import { databaseUpdateNotice } from '../src/components/DatabaseUpdateNotice/DatabaseUpdateNotice'

const snapshot = (commit: string) => ({
  commit,
  path: `/data/host/${commit.slice(0, 12)}`,
  createdAt: '2026-11-25T00:00:00.000Z',
})
const view = (
  change: Partial<Extract<HostView, { available: true }>> = {},
): HostView => ({
  available: true,
  build: 'everyday',
  repo: '/Users/me/Dev/agent-center',
  runningFromSnapshot: true,
  isHostProject: true,
  current: snapshot('aaaaaaaaaaaaaaaa'),
  previous: null,
  latestCommit: 'aaaaaaaaaaaaaaaa',
  behind: 0,
  updateAvailable: false,
  ...change,
})

test('host controls show only on the Agent Center project', () => {
  assert.deepEqual(hostUpdateSummary(undefined), { visible: false })
  assert.deepEqual(
    hostUpdateSummary({
      available: false,
      isHostProject: false,
      runningFromSnapshot: false,
    }),
    { visible: false },
  )
  assert.deepEqual(hostUpdateSummary(view({ isHostProject: false })), { visible: false })
})

test('an available update is highlighted and offers update and rollback', () => {
  const summary = hostUpdateSummary(
    view({
      latestCommit: 'bbbbbbbbbbbbbbbb',
      behind: 3,
      updateAvailable: true,
      previous: snapshot('cccccccccccccccc'),
    }),
  )
  assert.ok(summary.visible)
  assert.equal(summary.label, '3 updates')
  assert.equal(summary.highlight, true)
  assert.equal(summary.canUpdate, true)
  assert.equal(summary.updateLabel, 'Update to bbbbbbb')
  assert.equal(summary.canRollBack, true)
  assert.match(summary.title, /runs aaaaaaa; local main is at bbbbbbb/)
  const one = hostUpdateSummary(
    view({ latestCommit: 'b', behind: 1, updateAvailable: true }),
  )
  assert.equal(one.visible && one.label, '1 update')
})

test('an up-to-date host shows its commit and cannot update', () => {
  const summary = hostUpdateSummary(view({ previous: snapshot('cccccccccccccccc') }))
  assert.ok(summary.visible)
  assert.equal(summary.label, 'aaaaaaa')
  assert.equal(summary.highlight, false)
  assert.equal(summary.canUpdate, false)
  assert.equal(summary.canRollBack, true)
  const alone = hostUpdateSummary(view())
  assert.equal(alone.visible && alone.canRollBack, false)
})

test('Agent Center Preview without an Agent Center build offers to create one', () => {
  const summary = hostUpdateSummary(
    view({
      build: 'dev',
      current: null,
      runningFromSnapshot: false,
      latestCommit: 'dddddddddddd',
      updateAvailable: true,
    }),
  )
  assert.ok(summary.visible)
  assert.equal(summary.label, 'No Agent Center build')
  assert.equal(summary.updateLabel, 'Create Agent Center from Main (ddddddd)')
  assert.equal(summary.canRollBack, false)
})

test('Agent Center Preview promotes main to Agent Center without restarting itself', () => {
  const summary = hostUpdateSummary(
    view({
      build: 'dev',
      runningFromSnapshot: false,
      latestCommit: 'bbbbbbbbbbbbbbbb',
      behind: 2,
      updateAvailable: true,
      previous: snapshot('cccccccccccccccc'),
    }),
  )
  assert.ok(summary.visible)
  assert.equal(summary.label, '2 updates to promote')
  assert.equal(summary.updateLabel, 'Promote bbbbbbb to Agent Center')
  assert.equal(summary.canRollBack, false)
  const current = hostUpdateSummary(view({ build: 'dev', runningFromSnapshot: false }))
  assert.equal(current.visible && current.label, 'Agent Center aaaaaaa')
})

test('a background update shows while it is prepared and while it waits for agents', () => {
  const preparing = hostUpdateSummary(view({ preparing: true, updateAvailable: true }))
  assert.ok(preparing.visible)
  assert.equal(preparing.label, 'Preparing update…')
  assert.equal(preparing.canUpdate, false)
  const waiting = hostUpdateSummary(
    view({
      restartPending: true,
      current: snapshot('bbbbbbbbbbbbbbbb'),
      update: { phase: 'waiting', reason: 'An agent is still running in demo.' },
    }),
  )
  assert.ok(waiting.visible)
  assert.equal(waiting.label, 'Update ready')
  assert.match(
    waiting.title,
    /agent is still running in demo\. Agent Center restarts into bbbbbbb/,
  )
  // Promoted elsewhere, the update waits until the person restarts into it.
  const ready = hostUpdateSummary(
    view({ restartPending: true, current: snapshot('bbbbbbbbbbbbbbbb') }),
  )
  assert.ok(ready.visible)
  assert.equal(ready.label, 'Update ready')
  assert.equal(ready.canUpdate, true)
  assert.equal(ready.updateLabel, 'Restart into bbbbbbb')
  const failed = hostUpdateSummary(
    view({
      updateAvailable: true,
      update: { phase: 'failed', message: 'npm ci failed' },
    }),
  )
  assert.equal(failed.visible && failed.error, 'npm ci failed')
})

test('a database migrated by Agent Center Preview offers Agent Center one-click update', () => {
  assert.deepEqual(databaseUpdateNotice({ newer: false, view: view() }), {
    visible: false,
  })
  const ready = databaseUpdateNotice({
    newer: true,
    view: view({ latestCommit: 'bbbbbbbbbbbbbbbb', updateAvailable: true }),
  })
  assert.ok(ready.visible)
  assert.equal(ready.title, 'Your database was updated by Agent Center Preview')
  assert.deepEqual(ready.action, { label: 'Update now', disabled: false })
  const preparing = databaseUpdateNotice({ newer: true, view: view({ preparing: true }) })
  assert.deepEqual(preparing.visible && preparing.action, {
    label: 'Preparing update…',
    disabled: true,
  })
  // Migrations not merged into main yet: updating cannot help.
  const unmerged = databaseUpdateNotice({ newer: true, view: view() })
  assert.ok(unmerged.visible)
  assert.match(unmerged.body, /not on local main yet/)
  assert.deepEqual(unmerged.action, { label: 'Update now', disabled: true })
  const dev = databaseUpdateNotice({ newer: true, view: view({ build: 'dev' }) })
  assert.ok(dev.visible)
  assert.equal(dev.title, 'Your database is newer than this checkout')
  assert.equal(dev.action, undefined)
})

test('the database banner hands the update to the Database Update Agent unless one is under way', () => {
  const ready = databaseUpdateNotice({
    newer: true,
    view: view({ latestCommit: 'bbbbbbbbbbbbbbbb', updateAvailable: true }),
  })
  assert.deepEqual(ready.visible && ready.agent, { label: 'Update with agent' })
  // Not on main yet: the agent is the way forward.
  const unmerged = databaseUpdateNotice({ newer: true, view: view() })
  assert.deepEqual(unmerged.visible && unmerged.agent, { label: 'Update with agent' })
  const dev = databaseUpdateNotice({ newer: true, view: view({ build: 'dev' }) })
  assert.deepEqual(dev.visible && dev.agent, { label: 'Fix with agent' })
  for (const busy of [view({ preparing: true }), view({ restartPending: true })]) {
    const notice = databaseUpdateNotice({ newer: true, view: busy })
    assert.ok(notice.visible)
    assert.equal(notice.agent, undefined)
  }
  // A promoted update is ready: Update now restarts into it.
  const restart = databaseUpdateNotice({
    newer: true,
    view: view({ restartPending: true }),
  })
  assert.deepEqual(restart.visible && restart.action, {
    label: 'Update now',
    disabled: false,
  })
})

test('the title bar shows host controls inside projects', async () => {
  const source = await readFile(
    join(
      import.meta.dirname,
      '..',
      'src',
      'components',
      'DesktopTitleBar',
      'DesktopTitleBar.tsx',
    ),
    'utf8',
  )
  assert.match(source, /outsideProject \? null : <HostUpdateControls \/>/)
})
