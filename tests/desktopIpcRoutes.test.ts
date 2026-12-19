import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { z } from 'zod'

import {
  readBrowserFavorites,
  toggleBrowserFavorite,
  writeBrowserFavorites,
} from '../desktop/browserHistory/browserHistoryStore'
import {
  acceptIpcCall,
  ipcRouteFor,
  type IpcSenders,
} from '../desktop/ipcRoutes/ipcRoute'
import {
  layoutFile,
  readJsonFile,
  readLayoutRequest,
  startupFile,
} from '../desktop/layoutStore/layoutStore'
import { readPreviewKeyShortcut } from '../desktop/previewViews/previewKeyShortcut'

type Window = { name: string }
const route = ipcRouteFor<Window>()
const own: Window = { name: 'own' }
const senders: IpcSenders<Window> = {
  window: () => own,
  appFrame: () => undefined,
  pageFrame: () => own,
  projectsScreen: () => undefined,
}
const event = {} as Electron.IpcMainInvokeEvent

test('an IPC call is refused for the wrong window, then for bad arguments', () => {
  const pin = route({
    channel: 'test:pin',
    mode: 'invoke',
    sender: 'window',
    denied: 'Invalid pin request.',
    args: [z.string(), z.boolean()],
    handle: () => undefined,
  })
  assert.deepEqual(acceptIpcCall({ route: pin, senders, event, args: ['/repo', true] }), {
    target: own,
    args: ['/repo', true],
  })
  assert.deepEqual(
    acceptIpcCall({ route: pin, senders, event, args: ['/repo', 'yes'] }),
    {
      refused: 'Invalid pin request.',
    },
  )
  const frame = route({ ...pin, sender: 'appFrame' })
  assert.deepEqual(
    acceptIpcCall({ route: frame, senders, event, args: ['/repo', true] }),
    {
      refused: 'Invalid pin request.',
    },
  )
})

test('an IPC call keeps extra arguments and defaults its refusal message', () => {
  const load = route({
    channel: 'test:load',
    mode: 'invoke',
    sender: 'projectsScreen',
    handle: () => undefined,
  })
  assert.deepEqual(acceptIpcCall({ route: load, senders, event, args: [] }), {
    refused: 'Invalid sender',
  })
  const save = route({
    channel: 'test:save',
    mode: 'invoke',
    sender: 'pageFrame',
    invalid: 'Layout is invalid',
    args: [z.object({ id: z.string() })],
    handle: () => undefined,
  })
  assert.deepEqual(
    acceptIpcCall({ route: save, senders, event, args: [{ id: 'a', extra: 1 }, 'more'] }),
    { target: own, args: [{ id: 'a' }, 'more'] },
  )
  assert.deepEqual(acceptIpcCall({ route: save, senders, event, args: [] }), {
    refused: 'Layout is invalid',
  })
})

test('a sender kind the registration does not serve refuses the call', () => {
  const overlayOnly = route({
    channel: 'test:overlay',
    mode: 'send',
    sender: 'projectWheel',
    handle: () => undefined,
  })
  assert.deepEqual(acceptIpcCall({ route: overlayOnly, senders, event, args: [] }), {
    refused: 'Invalid sender',
  })
  assert.deepEqual(
    acceptIpcCall({
      route: overlayOnly,
      senders: { projectWheel: () => own },
      event,
      args: [],
    }),
    { target: own, args: [] },
  )
})

const key = (props: Partial<Parameters<typeof readPreviewKeyShortcut>[0]>) =>
  readPreviewKeyShortcut({
    key: '',
    code: '',
    alt: false,
    meta: false,
    control: false,
    shift: false,
    ...props,
  }).action

test('preview pages keep app shortcuts and pass every other key to the page', () => {
  assert.equal(key({ alt: true, code: 'KeyA', key: 'å' }), 'npm-scripts')
  assert.equal(key({ alt: true, meta: true, key: 'f' }), null)
  assert.equal(key({ key: 'F12' }), 'devtools')
  assert.equal(key({ key: 'r' }), null)
  assert.equal(key({ meta: true, key: 'r' }), 'reload')
  assert.equal(key({ control: true, shift: true, key: 'r' }), null)
  assert.equal(key({ control: true, key: 'Tab' }), 'cycle-next')
  assert.equal(key({ control: true, shift: true, key: 'Tab' }), 'cycle-previous')
  assert.equal(key({ meta: true, key: 'f' }), 'find')
  assert.equal(key({ meta: true, key: 'l' }), 'focus-address')
  assert.equal(key({ meta: true, key: 'p' }), 'file-search')
  assert.equal(key({ meta: true, key: 't' }), 'new-tab')
  assert.equal(key({ meta: true, shift: true, key: 'T' }), 'reopen-tab')
  assert.equal(key({ meta: true, key: 'w' }), 'close-tab')
  assert.equal(key({ meta: true, key: '=' }), 'zoom-in')
  assert.equal(key({ meta: true, key: '-' }), 'zoom-out')
  assert.equal(key({ meta: true, key: '0' }), 'zoom-reset')
  assert.equal(key({ meta: true, key: 'ArrowLeft' }), 'back')
  assert.equal(key({ meta: true, key: 'ArrowRight' }), 'forward')
  assert.equal(key({ meta: true, key: 'x' }), null)
})

test('layout requests name a scope directly or with a workspace', () => {
  assert.deepEqual(readLayoutRequest('sections'), { scope: 'sections' })
  assert.deepEqual(readLayoutRequest({ scope: 'terminal', workspaceId: 'worktree-1' }), {
    scope: 'terminal',
    workspaceId: 'worktree-1',
  })
  assert.deepEqual(readLayoutRequest(undefined), { scope: 'preview' })
  assert.deepEqual(readLayoutRequest({ scope: 'other' }), { scope: 'preview' })
  assert.equal(
    readLayoutRequest({ workspaceId: 'w'.repeat(300) }).workspaceId?.length,
    128,
  )
})

test('layout files keep their names, and the main workspace shares the project layout', () => {
  const props = { stateDirectory: '/state', project: '/repo' }
  const preview = layoutFile({ ...props, scope: 'preview' })
  assert.match(preview, /^\/state\/layout-[a-f0-9]{64}\.json$/)
  assert.match(
    layoutFile({ ...props, scope: 'workspace' }),
    /\/layout-workspace-[a-f0-9]{64}\.json$/,
  )
  assert.equal(layoutFile({ ...props, scope: 'preview', workspaceId: 'main' }), preview)
  assert.notEqual(
    layoutFile({ ...props, scope: 'preview', workspaceId: 'worktree-1' }),
    preview,
  )
  assert.equal(
    layoutFile({
      stateDirectory: '/state',
      project: '/repo-a',
      scope: 'workspace',
      workspaceId: 'global',
    }),
    '/state/layout-global-browser.json',
  )
  assert.equal(
    layoutFile({
      stateDirectory: '/state',
      project: '/repo-b',
      scope: 'workspace',
      workspaceId: 'global',
    }),
    '/state/layout-global-browser.json',
  )
  assert.match(
    startupFile({ userData: '/data', project: '/repo' }),
    /^\/data\/project-startup-[a-f0-9]{64}\.json$/,
  )
  const directory = mkdtempSync(join(tmpdir(), 'ac-layout-'))
  writeFileSync(join(directory, 'broken.json'), '{')
  assert.equal(readJsonFile(join(directory, 'broken.json')), null)
  assert.equal(readJsonFile(join(directory, 'missing.json')), null)
})

test('a favorite is added, updated and removed by URL, up to the limit', () => {
  const entry = (url: string, title = url) => ({ url, title, visitedAt: 1 })
  const added = toggleBrowserFavorite({
    entries: [entry('https://a.test/')],
    entry: entry('https://b.test/'),
    favorite: true,
  }).entries
  assert.deepEqual(
    added.map((item) => item.url),
    ['https://a.test/', 'https://b.test/'],
  )
  const renamed = toggleBrowserFavorite({
    entries: added,
    entry: entry('https://a.test/', 'A'),
    favorite: true,
  }).entries
  assert.equal(renamed[0]?.title, 'A')
  assert.equal(added[0]?.title, 'https://a.test/')
  assert.deepEqual(
    toggleBrowserFavorite({
      entries: renamed,
      entry: entry('https://a.test/'),
      favorite: false,
    }).entries.map((item) => item.url),
    ['https://b.test/'],
  )
  const full = Array.from({ length: 150 }, (_, index) => entry(`https://${index}.test/`))
  assert.throws(
    () =>
      toggleBrowserFavorite({
        entries: full,
        entry: entry('https://new.test/'),
        favorite: true,
      }),
    /Favorite limit reached/,
  )

  const userData = mkdtempSync(join(tmpdir(), 'ac-favorites-'))
  writeBrowserFavorites({ userData, project: '/repo', entries: added })
  assert.deepEqual(readBrowserFavorites({ userData, project: '/repo' }), added)
  assert.deepEqual(readBrowserFavorites({ userData, project: '/other' }), [])
})
