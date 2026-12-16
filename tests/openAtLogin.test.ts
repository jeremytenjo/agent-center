import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  OPEN_AT_LOGIN_LABEL,
  openAtLoginPlist,
  parseLauncher,
  syncOpenAtLogin,
} from '../desktop/openAtLogin/openAtLogin'

const launcher = { node: '/opt/node/bin/node', checkout: '/Users/me/Dev/agent & center' }

test('the login item starts Agent Center hidden through desktop/start.ts', () => {
  const { plist } = openAtLoginPlist({
    launcher,
    pathVariable: '/opt/node/bin:/usr/bin',
    log: '/tmp/open-at-login.log',
  })
  assert.match(plist, new RegExp(`<string>${OPEN_AT_LOGIN_LABEL}</string>`))
  assert.ok(
    plist.includes(
      '<string>/opt/node/bin/node</string><string>/Users/me/Dev/agent &amp; center/node_modules/tsx/dist/cli.mjs</string><string>/Users/me/Dev/agent &amp; center/desktop/start.ts</string><string>--hidden</string>',
    ),
  )
  assert.ok(plist.includes('<key>RunAtLoad</key><true/>'))
  assert.ok(plist.includes('<string>/opt/node/bin:/usr/bin</string>'))
})

test('the launcher comes from desktop/start.ts, or is missing', () => {
  assert.deepEqual(parseLauncher({ value: JSON.stringify(launcher) }).launcher, launcher)
  assert.equal(parseLauncher({ value: undefined }).launcher, null)
  assert.equal(parseLauncher({ value: '{"node":1}' }).launcher, null)
})

test('turning open at login on and off writes and removes only its own file', () => {
  const launchAgents = mkdtempSync(join(tmpdir(), 'launch-agents-'))
  const file = join(launchAgents, `${OPEN_AT_LOGIN_LABEL}.plist`)
  const base = {
    launcher,
    platform: 'darwin',
    pathVariable: '/usr/bin',
    log: join(launchAgents, 'logs', 'open-at-login.log'),
    launchAgents,
  }
  assert.deepEqual(syncOpenAtLogin({ ...base, enabled: false }), { supported: true })
  assert.equal(existsSync(file), false)
  assert.deepEqual(syncOpenAtLogin({ ...base, enabled: true }), { supported: true })
  assert.ok(readFileSync(file, 'utf8').includes('--hidden'))
  assert.deepEqual(syncOpenAtLogin({ ...base, enabled: false }), { supported: true })
  assert.equal(existsSync(file), false)
  // Without desktop/start.ts there is nothing to start at login.
  assert.match(
    syncOpenAtLogin({ ...base, launcher: null, enabled: true }).error ?? '',
    /npm run desktop/,
  )
  // Someone else's file stays.
  writeFileSync(file, '<plist/>')
  assert.match(syncOpenAtLogin({ ...base, enabled: false }).error ?? '', /Another file/)
  assert.equal(readFileSync(file, 'utf8'), '<plist/>')
  assert.deepEqual(syncOpenAtLogin({ ...base, platform: 'linux', enabled: true }), {
    supported: false,
  })
})
