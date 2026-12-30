import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  readPublishingPreferences,
  setAutoSchedulePlans,
  writePublishingPreferences,
} from '../src/modules/content/core/publishing/publishingPreferences/publishingPreferences'

test('automatic scheduling of agent plans is on until the person turns it off', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ac-publishing-preferences-'))
  try {
    assert.equal(readPublishingPreferences({ root }).preferences.autoSchedulePlans, true)
    assert.equal(
      readPublishingPreferences({ root: null }).preferences.autoSchedulePlans,
      true,
    )
    writePublishingPreferences({ root, preferences: { autoSchedulePlans: false } })
    assert.equal(readPublishingPreferences({ root }).preferences.autoSchedulePlans, false)
    assert.deepEqual(
      JSON.parse(
        await readFile(
          join(projectDataDirectory({ root: root }), 'publishing-preferences.json'),
          'utf8',
        ),
      ),
      {
        autoSchedulePlans: false,
        daily: readPublishingPreferences({ root }).preferences.daily,
      },
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('changing automatic scheduling describes itself before it writes', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ac-publishing-preferences-'))
  const previous = process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
  process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = root
  try {
    const described = setAutoSchedulePlans({ enabled: false, describe: true })
    assert.ok('confirmation' in described && described.confirmation.title)
    assert.equal(readPublishingPreferences({ root }).preferences.autoSchedulePlans, true)
    setAutoSchedulePlans({ enabled: false })
    assert.equal(readPublishingPreferences({ root }).preferences.autoSchedulePlans, false)
    delete process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
    assert.throws(() => setAutoSchedulePlans({ enabled: true }), /desktop/)
  } finally {
    if (previous === undefined) delete process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT
    else process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT = previous
    await rm(root, { recursive: true, force: true })
  }
})
