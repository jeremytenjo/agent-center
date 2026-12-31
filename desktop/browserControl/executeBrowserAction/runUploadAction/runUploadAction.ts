import { stat } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'

import type { TabDebugger } from '../../createTabDebugger/createTabDebugger'
import { readElement } from '../browserActionArgs/browserActionArgs'
import { clickElement } from '../utils/domInput/domInput'
import { callOnNode } from '../utils/resolveElement/resolveElement'

const MAX_FILES = 20
/** How long a click may take to open the page's file chooser. */
const CHOOSER_TIMEOUT_MS = 3_000

/** `single` or `multiple` for an `<input type=file>`, `other` for anything else. */
const READ_FILE_INPUT = `function () {
  if (!(this instanceof HTMLInputElement) || this.type !== 'file') return 'other'
  return this.multiple ? 'multiple' : 'single'
}`
const READ_FILE_NAMES = `function () {
  return Array.from(this.files || []).map((file) => file.name)
}`

async function readPaths(props: { value: unknown }): Promise<string[]> {
  const raw = Array.isArray(props.value) ? props.value : [props.value]
  const paths = raw.filter((item): item is string => typeof item === 'string' && !!item)
  if (!paths.length) throw new Error('paths is required: absolute paths of local files.')
  if (paths.length > MAX_FILES)
    throw new Error(`Upload at most ${MAX_FILES} files at once.`)
  return Promise.all(
    paths.map(async (path) => {
      if (!isAbsolute(path)) throw new Error(`Use an absolute path: ${path}`)
      const file = resolve(path)
      const info = await stat(file).catch(() => undefined)
      if (!info?.isFile()) throw new Error(`No file at ${file}.`)
      return file
    }),
  )
}

async function setFiles(props: {
  tab: TabDebugger
  backendNodeId: number
  label: string
  mode: 'single' | 'multiple'
  files: string[]
}): Promise<string[]> {
  if (props.mode === 'single' && props.files.length > 1)
    throw new Error('This file input takes one file. Pass a single path.')
  await props.tab.send({
    method: 'DOM.setFileInputFiles',
    params: { files: props.files, backendNodeId: props.backendNodeId },
  })
  const names = await callOnNode({
    tab: props.tab,
    backendNodeId: props.backendNodeId,
    label: props.label,
    functionDeclaration: READ_FILE_NAMES,
  })
  return Array.isArray(names) ? names.map(String) : []
}

/**
 * Uploads local files without the native file picker. A file input gets the
 * files directly; any other element (an upload button, a drop zone, a label)
 * is clicked with the page's file chooser intercepted, and the files go to
 * the input that opened it. Either way the page sees a normal file selection
 * and its `input` and `change` events.
 */
export async function runUploadAction(props: {
  action: string
  payload: Record<string, unknown>
  tab: TabDebugger
}): Promise<Record<string, unknown> | null> {
  if (props.action !== 'upload_file') return null
  const files = await readPaths({ value: props.payload.paths })
  const element = await readElement({ tab: props.tab, payload: props.payload })
  const kind = await callOnNode({
    tab: props.tab,
    backendNodeId: element.backendNodeId,
    label: element.label,
    functionDeclaration: READ_FILE_INPUT,
  })
  if (kind === 'single' || kind === 'multiple') {
    const uploaded = await setFiles({ tab: props.tab, ...element, mode: kind, files })
    return { uploaded, via: 'file input' }
  }

  await props.tab.send({
    method: 'Page.setInterceptFileChooserDialog',
    params: { enabled: true },
  })
  try {
    const opened = props.tab.waitForEvent({
      method: 'Page.fileChooserOpened',
      timeoutMs: CHOOSER_TIMEOUT_MS,
    })
    await clickElement({ tab: props.tab, element, button: 'left', clickCount: 1 })
    const chooser = await opened
    if (!chooser)
      throw new Error(
        `${element.label} did not open a file chooser. Pass the ref of the upload button or file input.`,
      )
    if (typeof chooser.backendNodeId !== 'number')
      throw new Error('The page opened a file chooser without a file input to fill.')
    const uploaded = await setFiles({
      tab: props.tab,
      backendNodeId: chooser.backendNodeId,
      label: 'The file input',
      mode: chooser.mode === 'selectMultiple' ? 'multiple' : 'single',
      files,
    })
    return { uploaded, via: 'file chooser' }
  } finally {
    await props.tab
      .send({ method: 'Page.setInterceptFileChooserDialog', params: { enabled: false } })
      .catch(() => undefined)
  }
}
