import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createKeepAwake,
  findSleepAssertion,
  readKeepAwakeSettings,
  writeKeepAwakeSettings,
} from '../desktop/keepAwake/keepAwake'

const fakeBlocker = () => {
  const held = new Set<number>()
  let next = 1
  return {
    held,
    blocker: {
      start: (type: string) => {
        assert.equal(type, 'prevent-display-sleep')
        held.add(next)
        return next++
      },
      stop: (id: number) => void held.delete(id),
    },
  }
}

test('keep awake is off unless the setting says otherwise', () => {
  const root = mkdtempSync(join(tmpdir(), 'keep-awake-'))
  assert.deepEqual(readKeepAwakeSettings({ root }).settings, { enabled: false })
  mkdirSync(join(root, '.agent-center'))
  writeFileSync(join(root, '.agent-center', 'keep-awake.json'), '{"enabled":"yes"}')
  assert.deepEqual(readKeepAwakeSettings({ root }).settings, { enabled: false })
  writeKeepAwakeSettings({ root, settings: { enabled: true } })
  assert.deepEqual(readKeepAwakeSettings({ root }).settings, { enabled: true })
  assert.throws(() => writeKeepAwakeSettings({ root, settings: { enabled: 1 } }))
})

test('the Mac is held awake while the setting is on, whatever agents do', async () => {
  const root = mkdtempSync(join(tmpdir(), 'keep-awake-'))
  const { held, blocker } = fakeBlocker()
  const keepAwake = createKeepAwake({
    settingsRoot: () => root,
    powerSaveBlocker: blocker,
    verify: async () => ({ validation: { ok: true, message: 'listed' } }),
    intervalMs: 60_000,
  })
  keepAwake.start()
  assert.equal(held.size, 0, 'off by default')

  assert.equal((await keepAwake.save({ enabled: true })).active, true)
  assert.equal(held.size, 1)
  await keepAwake.save({ enabled: true })
  assert.equal(held.size, 1, 'never holds two assertions')

  assert.equal((await keepAwake.save({ enabled: false })).active, false)
  assert.equal(held.size, 0)

  await keepAwake.save({ enabled: true })
  keepAwake.stop()
  assert.equal(held.size, 0, 'quitting releases the assertion')
})

const PMSET = `Assertion status system-wide:
   PreventUserIdleDisplaySleep    1
   PreventUserIdleSystemSleep     1
Listed by owning process:
   pid 862(mds_stores): [0x000083e8000b9c9a] 00:00:00 BackgroundTask named: "com.apple.metadata.mds_stores.power"
   pid 69182(Electron): [0x000083b200019c8a] 00:00:54 NoDisplaySleepAssertion named: "Electron"
   pid 70000(Electron): [0x000083b200019c8b] 00:00:54 NoIdleSleepAssertion named: "Electron"
   pid 559(powerd): [0x000078ef0001943d] 00:46:49 PreventUserIdleSystemSleep named: "Powerd - Prevent sleep while display is on"
`

test('pmset output passes only with a sleep assertion owned by this process', () => {
  const found = findSleepAssertion({ output: PMSET, pid: 69182 }).validation
  assert.equal(found.ok, true)
  assert.match(found.message, /NoDisplaySleepAssertion/)
  assert.equal(
    findSleepAssertion({ output: PMSET, pid: 70000 }).validation.ok,
    false,
    'an idle-sleep assertion lets the display turn off',
  )
  assert.equal(findSleepAssertion({ output: PMSET, pid: 862 }).validation.ok, false)
  assert.equal(findSleepAssertion({ output: PMSET, pid: 6918 }).validation.ok, false)
  assert.match(
    findSleepAssertion({ output: PMSET, pid: 1 }).validation.message,
    /does not list a sleep assertion for Agent Center \(pid 1\)/,
  )
})

test('enabling saves only after the check passes and shows its error otherwise', async () => {
  const root = mkdtempSync(join(tmpdir(), 'keep-awake-'))
  const { held, blocker } = fakeBlocker()
  let verify = async () => ({ validation: { ok: false, message: 'pmset failed: boom' } })
  const keepAwake = createKeepAwake({
    settingsRoot: () => root,
    powerSaveBlocker: blocker,
    verify: () => verify(),
    intervalMs: 60_000,
  })

  const failed = await keepAwake.save({ enabled: true })
  assert.deepEqual(failed.validation, { ok: false, message: 'pmset failed: boom' })
  assert.equal(failed.settings.enabled, false, 'a failed check leaves it off')
  assert.equal(failed.active, false)
  assert.equal(held.size, 0, 'the temporary assertion is released')

  verify = async () => {
    throw new Error('spawn pmset ENOENT')
  }
  assert.equal(
    (await keepAwake.save({ enabled: true })).validation?.message,
    'spawn pmset ENOENT',
  )
  assert.equal(readKeepAwakeSettings({ root }).settings.enabled, false)

  let heldDuringCheck = 0
  verify = async () => {
    heldDuringCheck = held.size
    return { validation: { ok: true, message: 'listed' } }
  }
  const validatedOff = await keepAwake.validate()
  assert.equal(heldDuringCheck, 1, 'Validate holds the assertion while it checks')
  assert.equal(validatedOff.active, false, 'and releases it when the setting is off')
  assert.equal(held.size, 0)

  const enabled = await keepAwake.save({ enabled: true })
  assert.equal(enabled.settings.enabled, true)
  assert.equal(enabled.validation?.ok, true)
  assert.equal(held.size, 1)

  const validatedOn = await keepAwake.validate()
  assert.equal(validatedOn.active, true, 'Validate keeps the held assertion')
  assert.equal(held.size, 1)
  keepAwake.stop()
})
