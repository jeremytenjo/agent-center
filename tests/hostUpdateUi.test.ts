import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { hostUpdateSummary } from '../src/components/HostUpdateControls/HostUpdateControls'
import type { HostView } from '../src/components/PreviewWorkspace/NativePreview'

const snapshot = (commit: string) => ({
  commit,
  path: `/data/host/${commit.slice(0, 12)}`,
  createdAt: '2026-11-25T00:00:00.000Z',
})
const view = (
  change: Partial<Extract<HostView, { available: true }>> = {},
): HostView => ({
  available: true,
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
  assert.equal(summary.updateLabel, 'Update to bbbbbbb and Restart')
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

test('a host running from source offers to pin itself to main', () => {
  const summary = hostUpdateSummary(
    view({
      current: null,
      runningFromSnapshot: false,
      latestCommit: 'dddddddddddd',
      updateAvailable: true,
    }),
  )
  assert.ok(summary.visible)
  assert.equal(summary.label, 'Running from source')
  assert.equal(summary.updateLabel, 'Pin to Main (ddddddd) and Restart')
  assert.equal(summary.canRollBack, false)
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
