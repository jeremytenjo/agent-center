import type { BrowserControlView } from '../../browserControlTypes'
import type { TabDebugger } from '../../createTabDebugger/createTabDebugger'
import {
  limitSnapshot,
  findSnapshotLines,
} from '../../buildAccessibilitySnapshot/buildAccessibilitySnapshot'
import {
  readWebUrl,
  waitForLoad,
  readPngSize,
  readNumber,
  DEFAULT_SNAPSHOT_CHARS,
  readSnapshotLines,
  readString,
} from '../browserActionArgs/browserActionArgs'

/** Navigation and page inspection: loading, screenshots, snapshots, console and network. */
export async function runPageAction(props: {
  action: string
  payload: Record<string, unknown>
  tabId: string
  view: BrowserControlView
  tab: TabDebugger
}): Promise<Record<string, unknown> | null> {
  const webContents = props.view.webContents
  const payload = props.payload

  if (props.action === 'navigate') {
    const url = readWebUrl({ value: payload.url })
    const loaded = waitForLoad({ webContents, timeoutMs: 10_000 })
    await webContents.loadURL(url)
    await loaded
    return {}
  }
  if (props.action === 'reload') {
    const loaded = waitForLoad({ webContents, timeoutMs: 10_000 })
    webContents.reload()
    await loaded
    return {}
  }
  if (props.action === 'back' || props.action === 'forward') {
    const history = webContents.navigationHistory
    const navigated =
      props.action === 'back' ? history.canGoBack() : history.canGoForward()
    if (navigated) {
      const loaded = waitForLoad({ webContents, timeoutMs: 5_000 })
      if (props.action === 'back') history.goBack()
      else history.goForward()
      await loaded
    }
    return { navigated }
  }
  if (props.action === 'screenshot') {
    const bounds = props.view.getBounds()
    const png = await props.tab
      .send({ method: 'Page.captureScreenshot', params: { format: 'png' } })
      .then((result) => Buffer.from(String(result.data ?? ''), 'base64'))
      .catch(async () => (await webContents.capturePage()).toPNG())
    const imageSize = readPngSize({ png })
    return {
      width: bounds.width || imageSize.width,
      height: bounds.height || imageSize.height,
      imageWidth: imageSize.width,
      imageHeight: imageSize.height,
      mimeType: 'image/png',
      dataBase64: png.toString('base64'),
    }
  }
  if (props.action === 'snapshot') {
    const requested = readNumber({ value: payload.maxChars ?? payload.maxTextLength })
    const maxChars = requested
      ? Math.min(Math.max(requested, 2_000), 60_000)
      : DEFAULT_SNAPSHOT_CHARS
    const { lines } = await readSnapshotLines({ tab: props.tab })
    const limited = limitSnapshot({ lines, maxChars })
    return { snapshot: limited.text, truncated: limited.truncated }
  }
  if (props.action === 'find') {
    const query = readString({ value: payload.query })
    if (!query) throw new Error('query is required.')
    const limit = Math.min(Math.max(readNumber({ value: payload.limit }) ?? 30, 1), 100)
    const { lines } = await readSnapshotLines({ tab: props.tab })
    const found = findSnapshotLines({ lines, query, limit })
    return { query, matches: found.matches, total: found.total }
  }
  if (props.action === 'console_messages') {
    const onlyErrors = payload.onlyErrors === true
    const limit = Math.min(Math.max(readNumber({ value: payload.limit }) ?? 100, 1), 300)
    const messages = props.tab
      .consoleMessages()
      .filter((entry) => !onlyErrors || ['error', 'assert'].includes(entry.type))
      .slice(-limit)
    if (payload.clear === true) props.tab.clearConsole()
    return { messages }
  }
  if (props.action === 'network_requests') {
    const filter = readString({ value: payload.filter })?.toLowerCase()
    const limit = Math.min(Math.max(readNumber({ value: payload.limit }) ?? 100, 1), 300)
    const onlyFailed = payload.onlyFailed === true
    const requests = props.tab
      .networkRequests()
      .filter((entry) => !filter || entry.url.toLowerCase().includes(filter))
      .filter(
        (entry) => !onlyFailed || Boolean(entry.failed) || (entry.status ?? 0) >= 400,
      )
      .slice(-limit)
    return { requests }
  }
  if (props.action === 'handle_dialog') {
    const dialog = props.tab.dialog()
    if (!dialog) throw new Error('No dialog is open in this tab.')
    const promptText =
      typeof payload.promptText === 'string' ? payload.promptText : undefined
    await props.tab.send({
      method: 'Page.handleJavaScriptDialog',
      params: {
        accept: payload.accept !== false,
        ...(promptText !== undefined ? { promptText } : {}),
      },
    })
    return { handled: dialog }
  }
  return null
}
