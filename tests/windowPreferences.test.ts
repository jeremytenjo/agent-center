import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  readProjectWindowPreferences,
  writeProjectWindowPreferences,
} from '../desktop/windowPreferences/windowPreferences'

function withDirectory(run: (directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'window-preferences-'))
  try {
    run(directory)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

test('pin and composer view are saved per project and survive reload', () => {
  withDirectory((directory) => {
    const read = (project: string) => readProjectWindowPreferences({ directory, project })
    assert.deepEqual(read('/a'), { alwaysOnTop: false, composerView: false })
    writeProjectWindowPreferences({
      directory,
      project: '/a',
      preferences: { alwaysOnTop: true },
    })
    writeProjectWindowPreferences({
      directory,
      project: '/a',
      preferences: { composerView: true },
    })
    writeProjectWindowPreferences({
      directory,
      project: '/b',
      preferences: { composerView: false },
    })
    assert.deepEqual(read('/a'), { alwaysOnTop: true, composerView: true })
    assert.deepEqual(read('/b'), { alwaysOnTop: false, composerView: false })
    writeProjectWindowPreferences({
      directory,
      project: '/a',
      preferences: { alwaysOnTop: false },
    })
    assert.deepEqual(read('/a'), { alwaysOnTop: false, composerView: true })
  })
})

test('the old app-wide pin is the fallback for a project never saved', () => {
  withDirectory((directory) => {
    writeFileSync(join(directory, 'window-preferences.json'), '{"alwaysOnTop":true}')
    const read = (project: string) => readProjectWindowPreferences({ directory, project })
    assert.equal(read('/a').alwaysOnTop, true)
    writeProjectWindowPreferences({
      directory,
      project: '/a',
      preferences: { alwaysOnTop: false },
    })
    assert.equal(read('/a').alwaysOnTop, false)
    assert.equal(read('/b').alwaysOnTop, true)
  })
})

test('invalid preference files fall back safely', () => {
  withDirectory((directory) => {
    const read = () => readProjectWindowPreferences({ directory, project: '/a' })
    writeFileSync(join(directory, 'window-preferences.json'), '{invalid')
    assert.deepEqual(read(), { alwaysOnTop: false, composerView: false })
    writeFileSync(
      join(directory, 'window-preferences.json'),
      '{"alwaysOnTop":"true","projects":{"/a":{"composerView":"yes"}}}',
    )
    assert.deepEqual(read(), { alwaysOnTop: false, composerView: false })
  })
})
