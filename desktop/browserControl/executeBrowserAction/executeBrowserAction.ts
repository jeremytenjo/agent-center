import type {
  BrowserControlView,
  BrowserControlWebContents,
  BrowserControlWindow,
  BrowserTabInfo,
} from '../browserControlTypes'
import {
  buildAccessibilitySnapshot,
  findSnapshotLines,
  limitSnapshot,
  type AXNode,
} from '../buildAccessibilitySnapshot/buildAccessibilitySnapshot'
import type { AgentTabScope } from '../createAgentTabScope/createAgentTabScope'
import type { TabDebugger } from '../createTabDebugger/createTabDebugger'
import {
  clickAt,
  dragBetween,
  insertText,
  moveMouse,
  pressKey,
  wheelAt,
  type MouseButton,
} from './utils/dispatchInput/dispatchInput'
import {
  callOnNode,
  resolveBackendNodeId,
  resolveElementPoint,
} from './utils/resolveElement/resolveElement'

/** Calls that only look at a tab. Every other tab call acts on it and is refused once when the user changed the tab. */
const LOOK_ACTIONS = new Set([
  'snapshot',
  'find',
  'screenshot',
  'console_messages',
  'network_requests',
  'wait_for',
  'wait',
  // A dialog blocks the page; handling it must never wait for a fresh look.
  'handle_dialog',
])
const TAB_ACTIONS = new Set([
  ...LOOK_ACTIONS,
  'navigate',
  'reload',
  'back',
  'forward',
  'click',
  'hover',
  'type',
  'fill_form',
  'select_option',
  'press_key',
  'scroll',
  'mouse_wheel',
  'mouse_move_xy',
  'mouse_click_xy',
  'mouse_drag_xy',
  'eval',
  'close_tab',
])
const DEFAULT_SNAPSHOT_CHARS = 24_000
const DEFAULT_WAIT_TIMEOUT_MS = 5_000
const MAX_WAIT_MS = 10_000
const MAX_FORM_FIELDS = 50

/** Every action the control server accepts. */
export const BROWSER_ACTIONS = ['list_tabs', 'open_tab', ...TAB_ACTIONS]

function readString(props: { value: unknown }): string | undefined {
  return typeof props.value === 'string' && props.value.trim()
    ? props.value.trim()
    : undefined
}

function readNumber(props: { value: unknown }): number | undefined {
  const value = Number(props.value)
  return props.value !== undefined &&
    props.value !== null &&
    props.value !== '' &&
    Number.isFinite(value)
    ? Math.round(value)
    : undefined
}

function readButton(props: { value: unknown }): MouseButton {
  return props.value === 'right' || props.value === 'middle' ? props.value : 'left'
}

function readWebUrl(props: { value: unknown }): string {
  const raw = readString({ value: props.value })
  if (!raw) throw new Error('url is required.')
  const parsed = new URL(raw)
  if (!['http:', 'https:'].includes(parsed.protocol))
    throw new Error('Only http:// and https:// URLs are allowed.')
  return parsed.href
}

function waitForLoad(props: {
  webContents: BrowserControlWebContents
  timeoutMs: number
}): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      props.webContents.off('did-finish-load', done)
      props.webContents.off('did-fail-load', done)
      resolve()
    }
    const timer = setTimeout(done, props.timeoutMs)
    props.webContents.once('did-finish-load', done)
    props.webContents.once('did-fail-load', done)
  })
}

function readPngSize(props: { png: Buffer }): { width: number; height: number } {
  if (props.png.length < 24 || props.png.toString('ascii', 12, 16) !== 'IHDR')
    return { width: 0, height: 0 }
  return { width: props.png.readUInt32BE(16), height: props.png.readUInt32BE(20) }
}

function openTabs(props: {
  target: BrowserControlWindow
}): [string, BrowserControlView][] {
  return [...props.target.views.entries()].filter(
    ([, view]) => !view.webContents.isDestroyed(),
  )
}

function isShown(props: { view: BrowserControlView }): boolean {
  const bounds = props.view.getBounds()
  return props.view.getVisible() && bounds.width > 0 && bounds.height > 0
}

function listScopedTabs(props: {
  target: BrowserControlWindow
  scope: AgentTabScope
  agentId: string
}): { tabs: BrowserTabInfo[]; otherAgentTabs: number } {
  const entries = openTabs({ target: props.target })
  const { tabId: current } = props.scope.pick({
    agentId: props.agentId,
    tabs: entries.map(([id, view]) => ({ id, visible: isShown({ view }) })),
  })
  const tabs: BrowserTabInfo[] = []
  let otherAgentTabs = 0
  entries.forEach(([id, view]) => {
    const access = props.scope.access({ agentId: props.agentId, tabId: id })
    if (access === 'other-agent') {
      otherAgentTabs += 1
      return
    }
    tabs.push({
      id,
      url: view.webContents.getURL(),
      title: view.webContents.getTitle(),
      visible: view.getVisible(),
      bounds: view.getBounds(),
      access,
      current: id === current,
    })
  })
  return { tabs, otherAgentTabs }
}

function resolveTab(props: {
  target: BrowserControlWindow
  scope: AgentTabScope
  agentId: string
  tabId?: string
}): { tabId: string; view: BrowserControlView } {
  if (props.tabId) {
    const requested = props.target.views.get(props.tabId)
    if (!requested || requested.webContents.isDestroyed())
      throw new Error(`Browser tab "${props.tabId}" is not open.`)
    if (
      props.scope.access({ agentId: props.agentId, tabId: props.tabId }) === 'other-agent'
    )
      throw new Error(
        `Browser tab "${props.tabId}" belongs to another agent. Open your own tab with browser_tabs (action "open").`,
      )
    return { tabId: props.tabId, view: requested }
  }
  const entries = openTabs({ target: props.target })
  const { tabId } = props.scope.pick({
    agentId: props.agentId,
    tabs: entries.map(([id, view]) => ({ id, visible: isShown({ view }) })),
  })
  const view = tabId ? props.target.views.get(tabId) : undefined
  if (!tabId || !view)
    throw new Error(
      'No Browser panel tab is available to you. Open one with browser_tabs (action "open"), or ask the user to open the Browser panel in the workspace.',
    )
  return { tabId, view }
}

async function readElement(props: {
  tab: TabDebugger
  payload: Record<string, unknown>
}): Promise<{ backendNodeId: number; label: string }> {
  return resolveBackendNodeId({
    tab: props.tab,
    ...(readString({ value: props.payload.ref })
      ? { ref: readString({ value: props.payload.ref }) }
      : {}),
    ...(readString({ value: props.payload.selector })
      ? { selector: readString({ value: props.payload.selector }) }
      : {}),
  })
}

/** Selects an editable element's content so typed text replaces it; empties it when there is nothing to type. */
const SELECT_CONTENT = `function () {
  this.focus();
  if (this instanceof HTMLInputElement || this instanceof HTMLTextAreaElement) {
    try { this.select(); return 'selected'; } catch (error) {}
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(this), 'value')?.set;
    if (setter) setter.call(this, ''); else this.value = '';
    this.dispatchEvent(new Event('input', { bubbles: true }));
    return 'cleared';
  }
  if (this.isContentEditable) {
    const range = document.createRange();
    range.selectNodeContents(this);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return 'selected';
  }
  return 'focused';
}`

const FOCUS_ELEMENT = `function () { this.focus(); return true; }`

const READ_CHECKED = `function () {
  if ('checked' in this) return Boolean(this.checked);
  return this.getAttribute('aria-checked') === 'true';
}`

const SELECT_OPTIONS = `function (values) {
  if (!(this instanceof HTMLSelectElement)) throw new Error('The element is not a <select>. Click it and pick the option instead.');
  const picked = [];
  Array.from(this.options).forEach((option) => {
    const matches = values.some((value) => value === option.value || value === option.label || value === option.textContent.trim());
    if (this.multiple) option.selected = matches;
    else if (matches && !picked.length) option.selected = true;
    if (matches && (this.multiple || picked.length === 0)) picked.push(option.value);
  });
  if (!picked.length) throw new Error('No option matches: ' + values.join(', '));
  this.dispatchEvent(new Event('input', { bubbles: true }));
  this.dispatchEvent(new Event('change', { bubbles: true }));
  return picked;
}`

async function typeInto(props: {
  tab: TabDebugger
  element: { backendNodeId: number; label: string }
  text: string
  clear: boolean
}): Promise<void> {
  const state = await callOnNode({
    tab: props.tab,
    backendNodeId: props.element.backendNodeId,
    label: props.element.label,
    functionDeclaration: props.clear ? SELECT_CONTENT : FOCUS_ELEMENT,
  })
  if (props.text) await insertText({ tab: props.tab, text: props.text })
  else if (props.clear && state === 'selected')
    await pressKey({ tab: props.tab, key: 'Backspace' })
}

async function clickElement(props: {
  tab: TabDebugger
  element: { backendNodeId: number; label: string }
  button: MouseButton
  clickCount: number
}): Promise<{ x: number; y: number }> {
  const point = await resolveElementPoint({
    tab: props.tab,
    backendNodeId: props.element.backendNodeId,
    label: props.element.label,
  })
  await clickAt({
    tab: props.tab,
    x: point.x,
    y: point.y,
    button: props.button,
    clickCount: props.clickCount,
  })
  return point
}

async function evaluate(props: {
  tab: TabDebugger
  expression: string
  timeoutMs?: number
}): Promise<unknown> {
  const evaluated = await props.tab.send({
    method: 'Runtime.evaluate',
    params: {
      expression: props.expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    },
    ...(props.timeoutMs ? { timeoutMs: props.timeoutMs } : {}),
  })
  const exception = evaluated.exceptionDetails as
    | { text?: string; exception?: { description?: string } }
    | undefined
  if (exception)
    throw new Error(
      exception.exception?.description ?? exception.text ?? 'The page threw an error.',
    )
  const result = (evaluated.result ?? {}) as {
    value?: unknown
    description?: string
    unserializableValue?: string
  }
  return result.value !== undefined
    ? result.value
    : (result.unserializableValue ?? result.description)
}

async function readSnapshotLines(props: {
  tab: TabDebugger
}): Promise<{ lines: string[] }> {
  const tree = await props.tab.send({ method: 'Accessibility.getFullAXTree', params: {} })
  return buildAccessibilitySnapshot({ nodes: (tree.nodes ?? []) as AXNode[] })
}

async function waitUntil(props: {
  check: () => Promise<boolean>
  timeoutMs: number
}): Promise<{ matched: boolean }> {
  const deadline = Date.now() + props.timeoutMs
  const poll = async (): Promise<boolean> => {
    if (await props.check().catch(() => false)) return true
    if (Date.now() >= deadline) return false
    await new Promise((resolve) => setTimeout(resolve, 150))
    return poll()
  }
  return { matched: await poll() }
}

async function runTabAction(props: {
  action: string
  payload: Record<string, unknown>
  tabId: string
  view: BrowserControlView
  tab: TabDebugger
}): Promise<Record<string, unknown>> {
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
  if (props.action === 'click') {
    const button = readButton({ value: payload.button })
    const clickCount = Math.min(
      Math.max(readNumber({ value: payload.clickCount }) ?? 1, 1),
      3,
    )
    if (!readString({ value: payload.ref }) && !readString({ value: payload.selector })) {
      const x = readNumber({ value: payload.x })
      const y = readNumber({ value: payload.y })
      if (x === undefined || y === undefined)
        throw new Error(
          'Provide an element ref from browser_snapshot, or x and y coordinates.',
        )
      await clickAt({ tab: props.tab, x, y, button, clickCount })
      return { x, y }
    }
    const element = await readElement({ tab: props.tab, payload })
    return clickElement({ tab: props.tab, element, button, clickCount })
  }
  if (props.action === 'hover') {
    const element = await readElement({ tab: props.tab, payload })
    const point = await resolveElementPoint({
      tab: props.tab,
      backendNodeId: element.backendNodeId,
      label: element.label,
    })
    await moveMouse({ tab: props.tab, x: point.x, y: point.y })
    return point
  }
  if (props.action === 'type') {
    const text = typeof payload.text === 'string' ? payload.text : ''
    const hasTarget = Boolean(
      readString({ value: payload.ref }) ?? readString({ value: payload.selector }),
    )
    if (hasTarget) {
      const element = await readElement({ tab: props.tab, payload })
      await typeInto({ tab: props.tab, element, text, clear: payload.clear === true })
    } else if (text) await insertText({ tab: props.tab, text })
    if (payload.submit === true) await pressKey({ tab: props.tab, key: 'Enter' })
    return { typedLength: text.length, submitted: payload.submit === true }
  }
  if (props.action === 'fill_form') {
    const fields = Array.isArray(payload.fields)
      ? payload.fields.slice(0, MAX_FORM_FIELDS)
      : []
    if (!fields.length) throw new Error('fields is required.')
    const filled = await fields.reduce<Promise<{ ref: string; kind: string }[]>>(
      (previous, raw) =>
        previous.then(async (done) => {
          const field = (raw ?? {}) as Record<string, unknown>
          const ref = readString({ value: field.ref })
          if (!ref) throw new Error('Every field needs a ref from browser_snapshot.')
          const element = await resolveBackendNodeId({ tab: props.tab, ref })
          const kind = readString({ value: field.type }) ?? 'textbox'
          if (kind === 'checkbox' || kind === 'radio') {
            const wanted = field.value === true || field.value === 'true'
            const checked = await callOnNode({
              tab: props.tab,
              backendNodeId: element.backendNodeId,
              label: element.label,
              functionDeclaration: READ_CHECKED,
            })
            if (checked !== wanted)
              await clickElement({
                tab: props.tab,
                element,
                button: 'left',
                clickCount: 1,
              })
          } else if (kind === 'combobox' || kind === 'select') {
            await callOnNode({
              tab: props.tab,
              backendNodeId: element.backendNodeId,
              label: element.label,
              functionDeclaration: SELECT_OPTIONS,
              args: [[String(field.value ?? '')]],
            })
          } else {
            await typeInto({
              tab: props.tab,
              element,
              text: String(field.value ?? ''),
              clear: true,
            })
          }
          return [...done, { ref, kind }]
        }),
      Promise.resolve([]),
    )
    return { filled }
  }
  if (props.action === 'select_option') {
    const values = (
      Array.isArray(payload.values) ? payload.values : [payload.value]
    ).filter((value): value is string => typeof value === 'string')
    if (!values.length) throw new Error('values is required.')
    const element = await readElement({ tab: props.tab, payload })
    const selected = await callOnNode({
      tab: props.tab,
      backendNodeId: element.backendNodeId,
      label: element.label,
      functionDeclaration: SELECT_OPTIONS,
      args: [values],
    })
    return { selected }
  }
  if (props.action === 'press_key') {
    const key = readString({ value: payload.key })
    if (!key) throw new Error('key is required.')
    const modifiers = Array.isArray(payload.modifiers)
      ? payload.modifiers.filter((item): item is string => typeof item === 'string')
      : undefined
    return pressKey({ tab: props.tab, key, ...(modifiers?.length ? { modifiers } : {}) })
  }
  if (props.action === 'scroll' || props.action === 'mouse_wheel') {
    const bounds = props.view.getBounds()
    const x =
      readNumber({ value: payload.x }) ??
      Math.max(1, Math.round((bounds.width || 800) / 2))
    const y =
      readNumber({ value: payload.y }) ??
      Math.max(1, Math.round((bounds.height || 600) / 2))
    const deltaX = readNumber({ value: payload.deltaX }) ?? 0
    const deltaY = readNumber({ value: payload.deltaY }) ?? 400
    await wheelAt({ tab: props.tab, x, y, deltaX, deltaY })
    return { x, y, deltaX, deltaY }
  }
  if (props.action === 'mouse_move_xy' || props.action === 'mouse_click_xy') {
    const x = readNumber({ value: payload.x })
    const y = readNumber({ value: payload.y })
    if (x === undefined || y === undefined) throw new Error('x and y are required.')
    if (props.action === 'mouse_move_xy') await moveMouse({ tab: props.tab, x, y })
    else
      await clickAt({
        tab: props.tab,
        x,
        y,
        button: readButton({ value: payload.button }),
        clickCount: Math.min(
          Math.max(readNumber({ value: payload.clickCount }) ?? 1, 1),
          3,
        ),
      })
    return { x, y }
  }
  if (props.action === 'mouse_drag_xy') {
    const startX = readNumber({ value: payload.startX })
    const startY = readNumber({ value: payload.startY })
    const endX = readNumber({ value: payload.endX })
    const endY = readNumber({ value: payload.endY })
    if ([startX, startY, endX, endY].some((value) => value === undefined))
      throw new Error('startX, startY, endX, and endY are required.')
    await dragBetween({
      tab: props.tab,
      startX: startX!,
      startY: startY!,
      endX: endX!,
      endY: endY!,
    })
    return { startX, startY, endX, endY }
  }
  if (props.action === 'eval') {
    const expression = typeof payload.expression === 'string' ? payload.expression : ''
    if (!expression.trim()) throw new Error('expression is required.')
    return { result: await evaluate({ tab: props.tab, expression }) }
  }
  if (props.action === 'wait_for' || props.action === 'wait') {
    const started = Date.now()
    const text = readString({ value: payload.text })
    const textGone = readString({ value: payload.textGone })
    const selector = readString({ value: payload.selector })
    const ref = readString({ value: payload.ref })
    const requested = readNumber({ value: payload.timeoutMs })
    const timeoutMs =
      requested && requested > 0
        ? Math.min(requested, MAX_WAIT_MS)
        : DEFAULT_WAIT_TIMEOUT_MS
    if (!text && !textGone && !selector && !ref) {
      const ms = Math.min(
        Math.max(readNumber({ value: payload.ms ?? payload.timeMs }) ?? 500, 0),
        MAX_WAIT_MS,
      )
      await new Promise((resolve) => setTimeout(resolve, ms))
      return { waitedMs: Date.now() - started }
    }
    const bodyText = `(document.body ? document.body.innerText : '')`
    const { matched } = await waitUntil({
      timeoutMs,
      check: async () => {
        if (
          text &&
          !(await evaluate({
            tab: props.tab,
            expression: `${bodyText}.includes(${JSON.stringify(text)})`,
            timeoutMs: 2_000,
          }))
        )
          return false
        if (
          textGone &&
          (await evaluate({
            tab: props.tab,
            expression: `${bodyText}.includes(${JSON.stringify(textGone)})`,
            timeoutMs: 2_000,
          }))
        )
          return false
        if (
          selector &&
          !(await evaluate({
            tab: props.tab,
            expression: `Boolean(document.querySelector(${JSON.stringify(selector)}))`,
            timeoutMs: 2_000,
          }))
        )
          return false
        if (ref)
          await resolveBackendNodeId({ tab: props.tab, ref }).then((element) =>
            props.tab.send({
              method: 'DOM.describeNode',
              params: { backendNodeId: element.backendNodeId },
              timeoutMs: 2_000,
            }),
          )
        return true
      },
    })
    return { matched, waitedMs: Date.now() - started }
  }
  if (props.action === 'close_tab') {
    webContents.close()
    return { closed: true }
  }
  throw new Error(`Unsupported browser action: "${props.action}".`)
}

/**
 * Runs one agent request against the Browser panel tabs of a window. Tabs are
 * scoped per agent, every acting call is refused once (and reported) when the
 * user changed the tab since the agent last looked, and the page is driven
 * through the Chrome DevTools Protocol of that tab alone.
 */
export async function executeBrowserAction(props: {
  target: BrowserControlWindow
  scope: AgentTabScope
  agentId: string
  payload: Record<string, unknown>
  debuggerFor: (props: { webContents: BrowserControlWebContents }) => TabDebugger
}): Promise<Record<string, unknown>> {
  const action = readString({ value: props.payload.action }) ?? ''
  props.scope.prune({ openTabIds: openTabs({ target: props.target }).map(([id]) => id) })

  if (action === 'list_tabs')
    return listScopedTabs({
      target: props.target,
      scope: props.scope,
      agentId: props.agentId,
    })

  if (action === 'open_tab') {
    const url = readWebUrl({ value: props.payload.url })
    if (!props.target.openTab)
      throw new Error('This window cannot open Browser panel tabs.')
    const { tabId } = await props.target.openTab({ url })
    props.scope.claim({ agentId: props.agentId, tabId })
    const view = props.target.views.get(tabId)
    // The tab is adopted while its page may still be loading. Wait as navigate
    // does, so the agent's next snapshot reads the page and not a blank one.
    if (view?.webContents.isLoading?.())
      await waitForLoad({ webContents: view.webContents, timeoutMs: 10_000 })
    if (view) {
      const tab = props.debuggerFor({ webContents: view.webContents })
      props.scope.see({ agentId: props.agentId, tabId, activity: tab.userActivity() })
    }
    return {
      tabId,
      url: view?.webContents.getURL() ?? url,
      title: view?.webContents.getTitle() ?? '',
    }
  }

  if (!TAB_ACTIONS.has(action))
    throw new Error(`Unsupported browser action: "${action}".`)
  const resolved = resolveTab({
    target: props.target,
    scope: props.scope,
    agentId: props.agentId,
    ...(readString({ value: props.payload.tabId })
      ? { tabId: readString({ value: props.payload.tabId }) }
      : {}),
  })
  if (
    action === 'close_tab' &&
    props.scope.access({ agentId: props.agentId, tabId: resolved.tabId }) !== 'own'
  )
    throw new Error('You can close only tabs you opened with browser_tabs.')
  const webContents = resolved.view.webContents
  const tab = props.debuggerFor({ webContents })
  const acting = !LOOK_ACTIONS.has(action)
  const page = (): Record<string, unknown> => {
    if (webContents.isDestroyed()) return { tabId: resolved.tabId }
    const dialog = tab.dialog()
    return {
      tabId: resolved.tabId,
      url: webContents.getURL(),
      title: webContents.getTitle(),
      ...(dialog ? { dialog } : {}),
    }
  }

  if (
    acting &&
    props.scope.changedSinceSeen({
      agentId: props.agentId,
      tabId: resolved.tabId,
      activity: tab.userActivity(),
    })
  ) {
    props.scope.see({
      agentId: props.agentId,
      tabId: resolved.tabId,
      activity: tab.userActivity(),
    })
    return {
      ...page(),
      skipped: true,
      reason: `This tab changed since you last looked at it (${tab.lastUserActivity() ?? 'the user acted in it'}). Nothing was done, so the user's work is not overwritten. Take a new browser_snapshot or browser_screenshot, then decide again.`,
    }
  }

  if (acting) tab.beginAgentAction()
  try {
    const result = await runTabAction({
      action,
      payload: props.payload,
      tabId: resolved.tabId,
      view: resolved.view,
      tab,
    })
    return { ...page(), ...result }
  } finally {
    if (acting) tab.endAgentAction()
    if (!webContents.isDestroyed())
      props.scope.see({
        agentId: props.agentId,
        tabId: resolved.tabId,
        activity: tab.userActivity(),
      })
  }
}
