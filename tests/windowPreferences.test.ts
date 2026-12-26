import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  PROJECTS_WINDOW_PREFERENCES_KEY,
  readProjectWindowPreferences,
  windowPreferencesKey,
  writeProjectWindowPreferences,
} from '../desktop/windowPreferences/windowPreferences'
import {
  nextSavedWindowBounds,
  resolveInitialWindowBounds,
} from '../desktop/windowControls/windowFrameMath'
import {
  prepareMacSpaceHelper,
  windowNumberFromMediaSourceId,
} from '../desktop/windowControls/macWindowSpaces'

function withDirectory(run: (directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'window-preferences-'))
  try {
    run(directory)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

test('pin and chat view are saved per project and survive reload', () => {
  withDirectory((directory) => {
    const read = (project: string) => readProjectWindowPreferences({ directory, project })
    assert.deepEqual(read('/a'), {
      alwaysOnTop: false,
      chatView: false,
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
      preferences: { chatView: true },
    })
    writeProjectWindowPreferences({
      directory,
      project: '/b',
      preferences: { chatView: false },
    })
    assert.deepEqual(read('/a'), {
      alwaysOnTop: true,
      chatView: true,
      hiddenPanels: [],
    })
    assert.deepEqual(read('/b'), {
      alwaysOnTop: false,
      chatView: false,
      hiddenPanels: [],
    })
    writeProjectWindowPreferences({
      directory,
      project: '/a',
      preferences: { alwaysOnTop: false },
    })
    assert.deepEqual(read('/a'), {
      alwaysOnTop: false,
      chatView: true,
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
      chatView: false,
      hiddenPanels: [],
    })
    writeFileSync(
      join(directory, 'window-preferences.json'),
      '{"alwaysOnTop":"true","projects":{"/a":{"chatView":"yes"}}}',
    )
    assert.deepEqual(read(), {
      alwaysOnTop: false,
      chatView: false,
      hiddenPanels: [],
    })
  })
})

test('a file saved while Chat View was called Composer View keeps it on', () => {
  withDirectory((directory) => {
    writeFileSync(
      join(directory, 'window-preferences.json'),
      '{"alwaysOnTop":false,"projects":{"/a":{"composerView":true}}}',
    )
    assert.equal(
      readProjectWindowPreferences({ directory, project: '/a' }).chatView,
      true,
    )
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
      preferences: { chatView: true },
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

test('window bounds and macOS Space are saved per project and ignore malformed values', () => {
  withDirectory((directory) => {
    const read = (project: string) => readProjectWindowPreferences({ directory, project })
    writeProjectWindowPreferences({
      directory,
      project: '/a',
      preferences: {
        bounds: { x: 120.4, y: 80.6, width: 1280, height: 840, maximized: false },
        chatViewSize: { width: 420.6, height: 760 },
        macSpace: { uuid: '04763761-A86B-B1DB-09FB-1958826D834B', id: 59 },
      },
    })
    assert.deepEqual(read('/a').chatViewSize, { width: 421, height: 760 })
    assert.deepEqual(read('/a').bounds, {
      x: 120,
      y: 81,
      width: 1280,
      height: 840,
      maximized: false,
    })
    assert.deepEqual(read('/a').macSpace, {
      uuid: '04763761-A86B-B1DB-09FB-1958826D834B',
      id: 59,
    })
    assert.equal(read('/b').bounds, undefined)
    assert.equal(read('/b').macSpace, undefined)

    writeFileSync(
      join(directory, 'window-preferences.json'),
      JSON.stringify({
        projects: {
          '/bad': {
            bounds: { x: 0, y: 0, width: 50, height: 50 },
            chatViewSize: { width: 'wide', height: 50 },
            macSpace: { uuid: '   ', id: -1 },
          },
        },
      }),
    )
    assert.equal(read('/bad').bounds, undefined)
    assert.equal(read('/bad').macSpace, undefined)
    assert.equal(read('/bad').chatViewSize, undefined)
  })
})

test('homepage window uses a dedicated preferences key for bounds and macOS Space', () => {
  withDirectory((directory) => {
    const { key: homeKey } = windowPreferencesKey({
      directory: '/users/me/.agent-center',
      projectsScreen: true,
    })
    const { key: projectKey } = windowPreferencesKey({
      directory: '/users/me/project-a',
      projectsScreen: false,
    })
    assert.equal(homeKey, PROJECTS_WINDOW_PREFERENCES_KEY)
    assert.equal(projectKey, '/users/me/project-a')

    writeProjectWindowPreferences({
      directory,
      project: homeKey,
      preferences: {
        bounds: { x: 240, y: 120, width: 1360, height: 880, maximized: false },
        macSpace: { uuid: '11111111-2222-3333-4444-555555555555', id: 2 },
      },
    })
    assert.deepEqual(
      readProjectWindowPreferences({ directory, project: homeKey }).bounds,
      {
        x: 240,
        y: 120,
        width: 1360,
        height: 880,
        maximized: false,
      },
    )
    assert.equal(
      readProjectWindowPreferences({ directory, project: projectKey }).bounds,
      undefined,
    )
  })
})

test('resolveInitialWindowBounds restores reachable frames and clamps disconnected displays', () => {
  const primary = { x: 0, y: 25, width: 1728, height: 1080 }
  const external = { x: 1728, y: 0, width: 2560, height: 1440 }

  assert.deepEqual(resolveInitialWindowBounds({ displays: [primary] }).bounds, {
    width: 1440,
    height: 900,
    maximized: false,
  })

  const onExternal = resolveInitialWindowBounds({
    saved: { x: 1900, y: 120, width: 1600, height: 1000, maximized: true },
    displays: [primary, external],
  }).bounds
  assert.deepEqual(onExternal, {
    x: 1900,
    y: 120,
    width: 1600,
    height: 1000,
    maximized: true,
  })

  // Unplugging the external monitor clamps the window back onto the primary display.
  const afterUnplug = resolveInitialWindowBounds({
    saved: { x: 1900, y: 120, width: 1600, height: 1000 },
    displays: [primary],
  }).bounds
  assert.deepEqual(afterUnplug, {
    x: 128,
    y: 105,
    width: 1600,
    height: 1000,
    maximized: false,
  })
})

test('nextSavedWindowBounds preserves normal width while Chat View narrows the window', () => {
  const previous = { x: 100, y: 100, width: 1440, height: 900, maximized: true }
  const narrowed = { x: 320, y: 140, width: 340, height: 860, maximized: false }
  assert.deepEqual(
    nextSavedWindowBounds({
      current: narrowed,
      previous,
      chatViewActive: true,
    }).bounds,
    { x: 320, y: 140, width: 1440, height: 900, maximized: true },
  )
  assert.deepEqual(
    nextSavedWindowBounds({
      current: narrowed,
      previous,
      chatViewActive: false,
    }).bounds,
    narrowed,
  )
})

test('macWindowSpaces parses CGWindowID and compiles the helper on macOS', () => {
  assert.equal(
    windowNumberFromMediaSourceId({ mediaSourceId: 'window:3154:0' }).windowId,
    3154,
  )
  assert.equal(
    windowNumberFromMediaSourceId({ mediaSourceId: 'screen:1:0' }).windowId,
    null,
  )
  if (process.platform === 'darwin') {
    withDirectory((directory) => {
      const { helper } = prepareMacSpaceHelper({ cacheDirectory: directory })
      assert.ok(helper, 'expected macOS Space helper binary to compile')
    })
  }
})
