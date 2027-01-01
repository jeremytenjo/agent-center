import assert from 'node:assert/strict'
import test from 'node:test'
import type { BrowserWindow, Rectangle } from 'electron'
import {
  markChatViewReopenMaximized,
  setChatViewWindow,
} from '../desktop/windowControls/chatViewWindow'

function fakeWindow(start: Rectangle, maximized = false) {
  const calls: string[] = []
  let bounds = { ...start }
  let isMax = maximized
  const window = {
    getBounds: () => ({ ...bounds }),
    setBounds: (next: Rectangle) => {
      calls.push('setBounds')
      bounds = { ...next }
    },
    isMaximized: () => isMax,
    maximize: () => {
      calls.push('maximize')
      isMax = true
    },
    unmaximize: () => {
      calls.push('unmaximize')
      isMax = false
    },
  }
  return { window: window as unknown as BrowserWindow, current: () => bounds, calls }
}

test('Chat View narrows the window to the rail and restores its frame', () => {
  const start = { x: 40, y: 60, width: 1440, height: 900 }
  const fake = fakeWindow(start)
  setChatViewWindow(fake.window, { enabled: true, width: 384.4 })
  assert.deepEqual(fake.current(), { ...start, width: 384 })

  // Turning it on again keeps the original frame as the one to restore.
  setChatViewWindow(fake.window, { enabled: true, width: 420 })
  assert.equal(fake.current().width, 420)

  setChatViewWindow(fake.window, { enabled: false })
  assert.deepEqual(fake.current(), start)

  // Turning it off when it is not on does nothing.
  fake.calls.length = 0
  setChatViewWindow(fake.window, { enabled: false })
  assert.deepEqual(fake.calls, [])
})

test('Chat View keeps the rail width at its minimum and restores maximized windows', () => {
  const fake = fakeWindow({ x: 0, y: 0, width: 1440, height: 900 }, true)
  setChatViewWindow(fake.window, { enabled: true, width: 120 })
  assert.equal(fake.current().width, 300)
  assert.equal(fake.current().height, 900)
  setChatViewWindow(fake.window, { enabled: false })
  assert.equal(fake.current().width, 1440)
  assert.ok(fake.calls.includes('maximize'))
})

test('Chat View rejects a width that is not a number', () => {
  const fake = fakeWindow({ x: 0, y: 0, width: 1440, height: 900 })
  assert.throws(() =>
    setChatViewWindow(fake.window, { enabled: true, width: Number.NaN }),
  )
})

test('Chat View reopens at the size the person last gave it', () => {
  const start = { x: 40, y: 60, width: 1440, height: 900 }
  const fake = fakeWindow(start)
  setChatViewWindow(
    fake.window,
    { enabled: true, width: 384 },
    { savedSize: { width: 520, height: 700 } },
  )
  assert.deepEqual(fake.current(), { x: 40, y: 60, width: 520, height: 700 })
  setChatViewWindow(fake.window, { enabled: false })
  assert.deepEqual(fake.current(), start)
})

test('A window reopened in Chat View from a maximized frame maximizes again when it leaves', () => {
  const start = { x: 0, y: 0, width: 1440, height: 900 }
  const fake = fakeWindow(start)
  markChatViewReopenMaximized({ window: fake.window })
  setChatViewWindow(fake.window, { enabled: true, width: 384 })
  setChatViewWindow(fake.window, { enabled: false })
  assert.deepEqual(fake.current(), start)
  assert.equal(fake.window.isMaximized(), true)
})

test('Leaving Chat View before it narrowed still maximizes a reopened window', () => {
  const fake = fakeWindow({ x: 0, y: 0, width: 1440, height: 900 })
  markChatViewReopenMaximized({ window: fake.window })
  setChatViewWindow(fake.window, { enabled: false })
  assert.deepEqual(fake.calls, ['maximize'])
  fake.calls.length = 0
  setChatViewWindow(fake.window, { enabled: false })
  assert.deepEqual(fake.calls, [])
})
