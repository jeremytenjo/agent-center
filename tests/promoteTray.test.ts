import assert from 'node:assert/strict'
import test from 'node:test'

import { promoteIconBitmap } from '../desktop/promoteTray/promoteIcon/promoteIcon'
import { promoteTrayState } from '../desktop/promoteTray/promoteTrayState/promoteTrayState'
import type { HostView } from '../src/utils/host/desktopBridgeTypes/desktopBridgeTypes'

const view = (
  change: Partial<Extract<HostView, { available: true }>> = {},
): HostView => ({
  available: true,
  build: 'dev',
  repo: '/Users/me/Dev/agent-center',
  runningFromSnapshot: false,
  isHostProject: false,
  current: {
    commit: 'aaaaaaaaaaaaaaaa',
    path: '/data/host/aaaaaaaaaaaa',
    createdAt: '2026-12-13T00:00:00.000Z',
  },
  previous: null,
  latestCommit: 'bbbbbbbbbbbbbbbb',
  behind: 1,
  updateAvailable: true,
  ...change,
})
const candidate = { id: 'ac/conversations/c-1' } as never

test('the menu bar shows Promote Agent Center Preview while there is something to promote', () => {
  assert.deepEqual(
    {
      ...promoteTrayState({ view: view() }),
      tooltip: undefined,
    },
    { visible: true, title: 'Promote Agent Center Preview', tooltip: undefined },
  )
  assert.equal(
    promoteTrayState({
      view: view({
        updateAvailable: false,
        promotion: { main: 'bbbbbbbbbbbbbbbb', candidates: [candidate, candidate] },
      }),
    }).title,
    'Promote Agent Center Preview (2)',
  )
})

test('the menu bar hides Promote when nothing waits or a promotion builds', () => {
  const hidden = { visible: false, title: '', tooltip: '' }
  assert.deepEqual(
    promoteTrayState({
      view: view({
        updateAvailable: false,
        latestCommit: 'aaaaaaaaaaaaaaaa',
        promotion: { main: 'aaaaaaaaaaaaaaaa', candidates: [] },
      }),
    }),
    hidden,
  )
  assert.deepEqual(promoteTrayState({ view: view({ preparing: true }) }), hidden)
  assert.deepEqual(promoteTrayState({ view: view({ build: 'everyday' }) }), hidden)
  assert.deepEqual(promoteTrayState({ view: undefined }), hidden)
})

test('the Promote icon is an arrow in a circle drawn in alpha only', () => {
  const { bitmap, size } = promoteIconBitmap()
  const alpha = (x: number, y: number): number => bitmap[(y * size + x) * 4 + 3]
  assert.equal(bitmap.length, size * size * 4)
  assert.equal(alpha(0, 0), 0)
  assert.ok(alpha(18, 3) > 200, 'the circle')
  assert.ok(alpha(17, 20) > 200, 'the arrow shaft')
  assert.equal(alpha(10, 26), 0)
  assert.ok(
    bitmap.every((value, index) => index % 4 === 3 || value === 0),
    'color channels stay black for a template image',
  )
})
