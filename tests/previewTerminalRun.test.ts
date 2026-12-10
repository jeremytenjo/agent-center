import assert from 'node:assert/strict'
import test from 'node:test'
import {
  resolvePreviewScript,
  shouldStartPreview,
} from '../src/pages/WorkspacePage/utils/previewScript'
import { probePreviewUrl } from '../src/pages/WorkspacePage/utils/probePreviewUrl/probePreviewUrl'
import { suggestPreviewScript } from '../src/components/PreviewScriptPicker/utils/suggestPreviewScript/suggestPreviewScript'
import {
  requestPreviewTerminalRun,
  takePreviewTerminalRun,
  subscribePreviewTerminalRun,
} from '../src/lib/previewTerminalRun'

test('does not ask for a preview npm script without a package.json', () => {
  assert.deepEqual(
    resolvePreviewScript({
      configured: null,
      customCommand: null,
      args: null,
      port: '8081',
      scripts: [],
      hasPackageJson: false,
    }),
    { script: null, command: null, error: null, fix: null },
  )
  // A configured preview.command still runs.
  assert.equal(
    resolvePreviewScript({
      configured: null,
      customCommand: 'python3',
      args: ['-m', 'http.server', '{port}'],
      port: '8081',
      scripts: [],
      hasPackageJson: false,
    }).command,
    'python3 -m http.server 8081',
  )
})

test('uses only the configured preview script or command', () => {
  assert.deepEqual(
    resolvePreviewScript({
      configured: 'web',
      customCommand: null,
      args: null,
      port: '3000',
      scripts: ['dev', 'web'],
    }),
    { script: 'web', command: 'npm run web', error: null, fix: null },
  )
  assert.deepEqual(
    resolvePreviewScript({
      configured: null,
      customCommand: null,
      args: null,
      port: '3000',
      scripts: ['dev'],
    }),
    {
      script: null,
      command: null,
      error:
        'Set the preview npm script in Project settings before starting the dev server.',
      fix: 'npm-script',
    },
  )
  assert.deepEqual(
    resolvePreviewScript({
      configured: 'dev',
      customCommand: null,
      args: null,
      port: '3003',
      scripts: ['dev', 'dev:nextjs'],
    }),
    { script: 'dev', command: 'npm run dev', error: null, fix: null },
  )
  assert.deepEqual(
    resolvePreviewScript({
      configured: 'missing',
      customCommand: null,
      args: null,
      port: '3000',
      scripts: ['dev'],
    }),
    {
      script: null,
      command: null,
      error:
        'The preview script “missing” is not in package.json. Update it in Project settings.',
      fix: 'npm-script',
    },
  )
  assert.deepEqual(
    resolvePreviewScript({
      configured: null,
      customCommand: 'vite',
      args: ['--port', '{port}'],
      port: '3000',
      scripts: [],
    }),
    { script: '__preview__', command: 'vite --port 3000', error: null, fix: null },
  )
})

test('queues a preview terminal request until its workspace consumes it', () => {
  let notifications = 0
  const unsubscribe = subscribePreviewTerminalRun(() => notifications++)
  requestPreviewTerminalRun({
    workspaceId: 'main',
    title: 'npm run dev',
    command: 'npm run dev',
    script: 'dev',
  })
  assert.equal(notifications, 1)
  assert.equal(takePreviewTerminalRun({ workspaceId: 'other' }).request, null)
  assert.equal(
    takePreviewTerminalRun({ workspaceId: 'main' }).request?.command,
    'npm run dev',
  )
  assert.equal(takePreviewTerminalRun({ workspaceId: 'main' }).request, null)
  unsubscribe()
})

test('does not start a dev server over one that already serves the preview', () => {
  assert.equal(shouldStartPreview({ status: 'checking', devRunning: false }), false)
  assert.equal(shouldStartPreview({ status: 'running', devRunning: false }), false)
  assert.equal(shouldStartPreview({ status: 'unavailable', devRunning: true }), false)
  assert.equal(shouldStartPreview({ status: 'unavailable', devRunning: false }), true)
})

test('suggests the configured, then a conventional, then the first preview script', () => {
  assert.deepEqual(
    suggestPreviewScript({ scripts: ['build', 'web', 'dev'], current: 'web' }),
    { script: 'web' },
  )
  assert.deepEqual(
    suggestPreviewScript({ scripts: ['build', 'start', 'dev'], current: 'gone' }),
    { script: 'dev' },
  )
  assert.deepEqual(suggestPreviewScript({ scripts: ['build', 'start'], current: null }), {
    script: 'start',
  })
  assert.deepEqual(suggestPreviewScript({ scripts: ['build', 'lint'], current: null }), {
    script: 'build',
  })
  assert.deepEqual(suggestPreviewScript({ scripts: [], current: null }), { script: null })
})

test('detects an already-listening local preview port without waiting on HTTP fetch', async () => {
  let fetchCalled = false
  const hangingFetch = (() => {
    fetchCalled = true
    return new Promise<Response>(() => undefined)
  }) as unknown as typeof fetch

  const sameProject = await probePreviewUrl({
    url: 'http://127.0.0.1:3003',
    checksOwner: true,
    getPortStatus: async ({ path }) => {
      assert.equal(path, '/api/project/preview-port?url=http%3A%2F%2F127.0.0.1%3A3003')
      return {
        port: 3003,
        listening: true,
        owner: { pid: 123, path: '/repo/social-seed', name: 'social-seed' },
        sameProject: true,
        freePort: null,
      }
    },
    fetchUrl: hangingFetch,
  })
  assert.deepEqual(sameProject, { running: true, conflict: null })
  assert.equal(fetchCalled, false)

  const externalListener = await probePreviewUrl({
    url: 'http://127.0.0.1:3003',
    checksOwner: true,
    getPortStatus: async () => ({
      port: 3003,
      listening: true,
      owner: null,
      sameProject: false,
      freePort: null,
    }),
    fetchUrl: hangingFetch,
  })
  assert.deepEqual(externalListener, { running: true, conflict: null })

  const foreignOwner = { pid: 456, path: '/repo/other-app', name: 'other-app' }
  const conflict = await probePreviewUrl({
    url: 'http://127.0.0.1:3003',
    checksOwner: true,
    getPortStatus: async () => ({
      port: 3003,
      listening: true,
      owner: foreignOwner,
      sameProject: false,
      freePort: 3004,
    }),
    fetchUrl: hangingFetch,
  })
  assert.deepEqual(conflict, {
    running: true,
    conflict: { port: 3003, owner: foreignOwner, freePort: 3004 },
  })

  const closed = await probePreviewUrl({
    url: 'http://127.0.0.1:3003',
    checksOwner: true,
    getPortStatus: async () => ({
      port: 3003,
      listening: false,
      owner: null,
      sameProject: false,
      freePort: null,
    }),
    fetchUrl: hangingFetch,
  })
  assert.deepEqual(closed, { running: false, conflict: null })
  assert.equal(fetchCalled, false)
})
