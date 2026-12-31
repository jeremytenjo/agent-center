import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import type { TabDebugger } from '../desktop/browserControl/createTabDebugger/createTabDebugger'
import { createEventWaiters } from '../desktop/browserControl/createTabDebugger/utils/createEventWaiters/createEventWaiters'
import { runUploadAction } from '../desktop/browserControl/executeBrowserAction/runUploadAction/runUploadAction'
import { BROWSER_TOOLS } from '../src/mcp/tools/browserTools'

type Command = { method: string; params: Record<string, unknown> }

/**
 * A tab whose element e5 is `kind`. Clicking a non-input element opens a file
 * chooser for input 9 when `opensChooser` is set and interception is on.
 */
function fakeTab(props: {
  kind: 'single' | 'multiple' | 'other'
  opensChooser?: 'selectSingle' | 'selectMultiple'
}): { tab: TabDebugger; commands: Command[] } {
  const commands: Command[] = []
  const events = createEventWaiters()
  let intercepting = false
  let files: string[] = []
  const send: TabDebugger['send'] = async ({ method, params = {} }) => {
    commands.push({ method, params })
    if (method === 'Page.setInterceptFileChooserDialog')
      intercepting = params.enabled === true
    if (method === 'DOM.resolveNode')
      return { object: { objectId: `node-${String(params.backendNodeId)}` } }
    if (method === 'DOM.getContentQuads')
      return { quads: [[10, 10, 30, 10, 30, 30, 10, 30]] }
    if (method === 'DOM.setFileInputFiles') files = params.files as string[]
    if (method === 'Input.dispatchMouseEvent' && params.type === 'mouseReleased')
      if (intercepting && props.opensChooser)
        queueMicrotask(() =>
          events.onMessage(
            ...([
              {},
              'Page.fileChooserOpened',
              { mode: props.opensChooser, backendNodeId: 9 },
            ] as never[]),
          ),
        )
    if (method === 'Runtime.callFunctionOn') {
      const declaration = String(params.functionDeclaration)
      if (declaration.includes("this.type !== 'file'"))
        return { result: { value: props.kind } }
      if (declaration.includes('this.files'))
        return { result: { value: files.map((file) => file.split('/').pop()) } }
    }
    return {}
  }
  const tab = {
    send,
    waitForEvent: events.waitFor,
  } as unknown as TabDebugger
  return { tab, commands }
}

async function tempFiles(t: test.TestContext, names: string[]): Promise<string[]> {
  const directory = await mkdtemp(join(tmpdir(), 'ac-upload-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  return Promise.all(
    names.map(async (name) => {
      const path = join(directory, name)
      await writeFile(path, 'x')
      return path
    }),
  )
}

test('upload_file sets files on a file input directly', async (t) => {
  const paths = await tempFiles(t, ['a.pdf', 'b.pdf'])
  const { tab, commands } = fakeTab({ kind: 'multiple' })
  const result = await runUploadAction({
    action: 'upload_file',
    payload: { paths, ref: 'e5' },
    tab,
  })
  assert.deepEqual(result, { uploaded: ['a.pdf', 'b.pdf'], via: 'file input' })
  assert.deepEqual(
    commands.find((command) => command.method === 'DOM.setFileInputFiles')?.params,
    { files: paths, backendNodeId: 5 },
  )
  assert.ok(!commands.some((command) => command.method.startsWith('Input.')))
})

test('upload_file clicks an upload button with the file chooser intercepted', async (t) => {
  const [path] = await tempFiles(t, ['clip.mp4'])
  const { tab, commands } = fakeTab({ kind: 'other', opensChooser: 'selectSingle' })
  const result = await runUploadAction({
    action: 'upload_file',
    payload: { paths: [path], ref: 'e5' },
    tab,
  })
  assert.deepEqual(result, { uploaded: ['clip.mp4'], via: 'file chooser' })
  const methods = commands.map((command) => command.method)
  const set = methods.indexOf('DOM.setFileInputFiles')
  assert.ok(methods.indexOf('Page.setInterceptFileChooserDialog') < set)
  assert.equal(
    (commands[set]?.params as { backendNodeId?: number } | undefined)?.backendNodeId,
    9,
    'files go to the input that opened the chooser',
  )
  assert.deepEqual(commands.at(-1), {
    method: 'Page.setInterceptFileChooserDialog',
    params: { enabled: false },
  })
})

test(
  'upload_file reports a click that opens no chooser and turns interception off',
  { timeout: 10_000 },
  async (t) => {
    const [path] = await tempFiles(t, ['a.pdf'])
    const { tab, commands } = fakeTab({ kind: 'other' })
    await assert.rejects(
      runUploadAction({
        action: 'upload_file',
        payload: { paths: [path], ref: 'e5' },
        tab,
      }),
      /did not open a file chooser/,
    )
    assert.deepEqual(commands.at(-1)?.params, { enabled: false })
    assert.ok(!commands.some((command) => command.method === 'DOM.setFileInputFiles'))
  },
)

test('upload_file refuses relative, missing, and too many paths', async (t) => {
  const [path] = await tempFiles(t, ['a.pdf'])
  const { tab } = fakeTab({ kind: 'multiple' })
  const upload = (paths: unknown) =>
    runUploadAction({ action: 'upload_file', payload: { paths, ref: 'e5' }, tab })
  await assert.rejects(upload([]), /paths is required/)
  await assert.rejects(upload(['a.pdf']), /absolute path/)
  await assert.rejects(upload([`${path}.missing`]), /No file at/)
  await assert.rejects(upload(Array(21).fill(path)), /at most 20/)
  await assert.rejects(
    upload([join(path, '..')]),
    /No file at/,
    'a directory is not a file',
  )
})

test('upload_file gives a single-file input one file only', async (t) => {
  const paths = await tempFiles(t, ['a.pdf', 'b.pdf'])
  const { tab, commands } = fakeTab({ kind: 'single' })
  await assert.rejects(
    runUploadAction({ action: 'upload_file', payload: { paths, ref: 'e5' }, tab }),
    /takes one file/,
  )
  assert.ok(!commands.some((command) => command.method === 'DOM.setFileInputFiles'))
})

test('other actions pass through untouched', async () => {
  const { tab, commands } = fakeTab({ kind: 'other' })
  assert.equal(await runUploadAction({ action: 'click', payload: {}, tab }), null)
  assert.equal(commands.length, 0)
})

test('the browser_upload_file tool maps to upload_file', () => {
  const tool = BROWSER_TOOLS.find((item) => item.name === 'browser_upload_file')
  assert.equal(tool?.action, 'upload_file')
  assert.ok(!tool?.readOnly)
})
