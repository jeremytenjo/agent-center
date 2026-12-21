import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'

import {
  buildIdentity,
  buildStateDirectory,
  ownsProjectWheel,
  resolveBuild,
} from '../desktop/buildIdentity/buildIdentity'

const userData = '/Users/me/Library/Application Support/agent-center'

test('the build follows desktop/start.ts, else where the code runs from', () => {
  assert.equal(
    resolveBuild({ env: { AGENT_CENTER_BUILD: 'dev' }, home: '/x', userData }).build,
    'dev',
  )
  assert.equal(
    resolveBuild({ env: {}, home: join(userData, 'host', '0123456789ab'), userData })
      .build,
    'everyday',
  )
  assert.equal(
    resolveBuild({ env: {}, home: '/Users/me/Dev/agent-center', userData }).build,
    'dev',
  )
  assert.equal(
    resolveBuild({ env: {}, home: join(userData, 'host'), userData }).build,
    'dev',
  )
})

test('Agent Center Preview is a separate app that keeps its own Electron state', () => {
  const home = '/Users/me/Dev/agent-center'
  const everyday = buildIdentity({ build: 'everyday', home })
  const dev = buildIdentity({ build: 'dev', home })
  assert.equal(everyday.appName, 'Agent Center')
  assert.equal(dev.appName, 'Agent Center Preview')
  assert.equal(dev.bundleId, everyday.bundleId + '.dev')
  assert.notEqual(dev.iconPath, everyday.iconPath)
  assert.notEqual(dev.iconComposerPath, everyday.iconComposerPath)
  // Agent Center keeps the folder it always had; Preview nests its own.
  assert.equal(buildStateDirectory({ build: 'everyday', userData }).directory, userData)
  assert.equal(
    buildStateDirectory({ build: 'dev', userData }).directory,
    join(userData, 'builds', 'dev'),
  )
})

test('both builds have their icon artwork in the repository', async () => {
  const { existsSync } = await import('node:fs')
  const home = join(import.meta.dirname, '..')
  for (const build of ['everyday', 'dev'] as const) {
    const identity = buildIdentity({ build, home })
    assert.ok(existsSync(identity.iconPath), identity.iconPath)
    assert.ok(
      existsSync(join(identity.iconComposerPath, 'icon.json')),
      identity.iconComposerPath,
    )
  }
})

test('only Agent Center takes the Project Wheel, so the wheel never opens items in Preview', () => {
  assert.equal(ownsProjectWheel({ build: 'everyday', env: {} }), true)
  assert.equal(ownsProjectWheel({ build: 'dev', env: {} }), false)
  assert.equal(ownsProjectWheel({ build: 'dev', env: { AGENT_CENTER_TEST: '1' } }), true)
})
