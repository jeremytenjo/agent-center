import assert from 'node:assert/strict'
import test from 'node:test'
import {
  resolvePreviewScript,
  shouldStartPreview,
} from '../src/pages/WorkspacePage/utils/previewScript'
import {
  requestPreviewTerminalRun,
  takePreviewTerminalRun,
  subscribePreviewTerminalRun,
} from '../src/lib/previewTerminalRun'

test('uses only the configured preview script or command', () => {
  assert.deepEqual(
    resolvePreviewScript({
      configured: 'web',
      customCommand: null,
      args: null,
      port: '3000',
      scripts: ['dev', 'web'],
    }),
    { script: 'web', command: 'npm run web', error: null },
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
      error: 'Set the preview npm script in Project settings before starting the dev server.',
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
    { script: 'dev', command: 'npm run dev', error: null },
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
      error: 'The preview script “missing” is not in package.json. Update it in Project settings.',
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
    { script: '__preview__', command: 'vite --port 3000', error: null },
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