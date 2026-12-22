import assert from 'node:assert/strict'
import test from 'node:test'
import {
  loadDockableWorkspaceLayout,
  saveDockableWorkspaceLayout,
} from '../src/modules/workspace/ui/DockableWorkspace/layoutStorage'

test('stores and restores panel positions and sizes from local storage', () => {
  const values = new Map<string, string>()
  const originalWindow = globalThis.window
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
      },
    },
  })
  try {
    const layout = {
      grid: { root: { data: [{ size: 380 }, { size: 900 }] }, width: 1280, height: 800 },
      panels: { agents: {}, main: {} },
    }
    assert.deepEqual(saveDockableWorkspaceLayout({ storageKey: 'workspace', layout }), {
      saved: true,
    })
    assert.deepEqual(loadDockableWorkspaceLayout({ storageKey: 'workspace' }), { layout })
    values.set('broken', '{')
    assert.deepEqual(loadDockableWorkspaceLayout({ storageKey: 'broken' }), {
      layout: null,
    })
  } finally {
    if (originalWindow === undefined) Reflect.deleteProperty(globalThis, 'window')
    else
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: originalWindow,
      })
  }
})
