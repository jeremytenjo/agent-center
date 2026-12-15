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
    assert.deepEqual(read('/a'), {
      alwaysOnTop: false,
      composerView: false,
      hiddenPanels: [],
    })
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
    assert.deepEqual(read('/a'), {
      alwaysOnTop: true,
      composerView: true,
      hiddenPanels: [],
    })
    assert.deepEqual(read('/b'), {
      alwaysOnTop: false,
      composerView: false,
      hiddenPanels: [],
    })
    writeProjectWindowPreferences({
      directory,
      project: '/a',
      preferences: { alwaysOnTop: false },
    })
    assert.deepEqual(read('/a'), {
      alwaysOnTop: false,
      composerView: true,
      hiddenPanels: [],
    })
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
    assert.deepEqual(read(), {
      alwaysOnTop: false,
      composerView: false,
      hiddenPanels: [],
    })
    writeFileSync(
      join(directory, 'window-preferences.json'),
      '{"alwaysOnTop":"true","projects":{"/a":{"composerView":"yes"}}}',
    )
    assert.deepEqual(read(), {
      alwaysOnTop: false,
      composerView: false,
      hiddenPanels: [],
    })
  })
})

test('hidden panel tabs are saved per project', () => {
  withDirectory((directory) => {
    const read = (project: string) => readProjectWindowPreferences({ directory, project })
    writeProjectWindowPreferences({
      directory,
      project: '/a',
      preferences: { hiddenPanels: ['notes', 'handoffs'] },
    })
    writeProjectWindowPreferences({
      directory,
      project: '/a',
      preferences: { composerView: true },
    })
    assert.deepEqual(read('/a').hiddenPanels, ['notes', 'handoffs'])
    assert.deepEqual(read('/b').hiddenPanels, [])
  })
})

test('hidden panel tabs keep only string ids from a hand-edited file', () => {
  withDirectory((directory) => {
    writeFileSync(
      join(directory, 'window-preferences.json'),
      JSON.stringify({
        projects: { '/a': { hiddenPanels: ['notes', 4, null] } },
      }),
    )
    assert.deepEqual(
      readProjectWindowPreferences({ directory, project: '/a' }).hiddenPanels,
      ['notes'],
    )
  })
})
