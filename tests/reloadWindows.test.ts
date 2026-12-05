import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  saveReloadWindows,
  takeReloadWindows,
} from '../desktop/reloadWindows/reloadWindows'
import {
  hostReloadExitCode,
  hostRestartExitCode,
} from '../desktop/hostSnapshot/hostSnapshot'

test('Reload brings back the open project windows once, and only right after the restart', async (t) => {
  const userData = await mkdtemp(join(tmpdir(), 'agent-center-reload-'))
  t.after(() => rm(userData, { recursive: true, force: true }))
  assert.deepEqual(takeReloadWindows({ userData }).projects, [])

  saveReloadWindows({ userData, projects: ['/work/a', '/work/b', '/work/a'], now: 1_000 })
  assert.deepEqual(takeReloadWindows({ userData, now: 2_000 }).projects, [
    '/work/a',
    '/work/b',
  ])
  // The list is consumed, so a later normal start opens the Projects window.
  assert.deepEqual(takeReloadWindows({ userData, now: 3_000 }).projects, [])
  assert.deepEqual(await readdir(userData), [])

  saveReloadWindows({ userData, projects: ['/work/a'], now: 1_000 })
  assert.deepEqual(takeReloadWindows({ userData, now: 1_000 + 10 * 60_000 }).projects, [])
})

test('Reload uses its own exit code so source mode is not switched to a snapshot', () => {
  assert.notEqual(hostReloadExitCode, hostRestartExitCode)
})
