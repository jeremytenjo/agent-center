import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  readWindowPreferences,
  writeWindowPreferences,
} from '../desktop/windowPreferences/windowPreferences'

test('window pin preference survives reload and falls back safely', () => {
  const directory = mkdtempSync(join(tmpdir(), 'window-preferences-'))
  try {
    assert.equal(readWindowPreferences({ directory }).alwaysOnTop, false)
    writeWindowPreferences({ directory, alwaysOnTop: true })
    assert.equal(readWindowPreferences({ directory }).alwaysOnTop, true)
    writeWindowPreferences({ directory, alwaysOnTop: false })
    assert.equal(readWindowPreferences({ directory }).alwaysOnTop, false)
    assert.deepEqual(
      JSON.parse(readFileSync(join(directory, 'window-preferences.json'), 'utf8')),
      { alwaysOnTop: false },
    )
    writeFileSync(join(directory, 'window-preferences.json'), '{invalid')
    assert.equal(readWindowPreferences({ directory }).alwaysOnTop, false)
    writeFileSync(join(directory, 'window-preferences.json'), '{"alwaysOnTop":"true"}')
    assert.equal(readWindowPreferences({ directory }).alwaysOnTop, false)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
