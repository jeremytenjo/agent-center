import assert from 'node:assert/strict'
import test from 'node:test'

import { AppErrorBoundary } from '../src/components/AppErrorBoundary/AppErrorBoundary'

test('Safari reloads once when a lazy module receives HTML from an older gateway', (t) => {
  const values = new Map<string, string>()
  const reload = t.mock.fn()
  const globals = {
    window: { location: { reload } },
    sessionStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    },
  }
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else Reflect.deleteProperty(globalThis, key)
    })
  }
  t.mock.method(console, 'error', () => undefined)

  const boundary = new AppErrorBoundary({ children: null })
  const info = { componentStack: '' }
  boundary.componentDidCatch(new Error('Unexpected render error'), info)
  assert.equal(reload.mock.callCount(), 0)

  const error = new TypeError(
    "'text/html' is not a valid JavaScript MIME type for module script 'https://agent.example/assets/PreviewWorkspace-old.js'.",
  )
  boundary.componentDidCatch(error, info)
  assert.equal(reload.mock.callCount(), 1)
  boundary.componentDidCatch(error, info)
  assert.equal(reload.mock.callCount(), 1)
})
