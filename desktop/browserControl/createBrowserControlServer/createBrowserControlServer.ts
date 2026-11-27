import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export type BrowserControlRect = {
  x: number
  y: number
  width: number
  height: number
}

export type BrowserControlImage = {
  toPNG: () => Buffer
  getSize: () => { width: number; height: number }
}

export type BrowserControlInputEvent =
  | {
      type: 'mouseMove' | 'mouseDown' | 'mouseUp'
      x: number
      y: number
      button?: 'left' | 'middle' | 'right'
      clickCount?: number
    }
  | {
      type: 'mouseWheel'
      x: number
      y: number
      deltaX: number
      deltaY: number
    }
  | {
      type: 'keyDown' | 'keyUp' | 'char'
      keyCode: string
      modifiers?: string[]
    }

export type BrowserControlWebContents = {
  getURL: () => string
  getTitle: () => string
  isDestroyed: () => boolean
  loadURL: (url: string) => Promise<void>
  reload: () => void
  capturePage: () => Promise<BrowserControlImage>
  executeJavaScript: (code: string, userGesture?: boolean) => Promise<unknown>
  sendInputEvent: (event: BrowserControlInputEvent) => void
  insertText: (text: string) => Promise<void>
  navigationHistory: {
    canGoBack: () => boolean
    canGoForward: () => boolean
    goBack: () => void
    goForward: () => void
  }
  once: (event: string, listener: (...args: unknown[]) => void) => void
  off: (event: string, listener: (...args: unknown[]) => void) => void
}

export type BrowserControlView = {
  getBounds: () => BrowserControlRect
  getVisible: () => boolean
  webContents: BrowserControlWebContents
}

export type BrowserControlWindow = {
  views: Map<string, BrowserControlView>
  isDestroyed: () => boolean
}

export type BrowserTabInfo = {
  id: string
  url: string
  title: string
  visible: boolean
  bounds: BrowserControlRect
}

const MAX_BODY_BYTES = 2 * 1024 * 1024
const DEFAULT_WAIT_TIMEOUT_MS = 5_000
const MAX_WAIT_MS = 10_000

function sendJson(props: {
  response: ServerResponse
  status: number
  body: unknown
}): void {
  const payload = JSON.stringify(props.body)
  props.response.writeHead(props.status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  })
  props.response.end(payload)
}

function readJsonBody(props: { request: IncomingMessage }): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let total = 0
    props.request.on('data', (chunk: Buffer) => {
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body is too large.'))
        props.request.destroy()
        return
      }
      chunks.push(chunk)
    })
    props.request.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) {
        resolve({})
        return
      }
      try {
        const parsed: unknown = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('Request body must be a JSON object.'))
          return
        }
        resolve(parsed as Record<string, unknown>)
      } catch {
        reject(new Error('Request body must be valid JSON.'))
      }
    })
    props.request.on('error', reject)
  })
}

function readBearerToken(props: { request: IncomingMessage }): string | undefined {
  const header = props.request.headers.authorization
  if (!header || !header.startsWith('Bearer ')) return undefined
  const token = header.slice('Bearer '.length).trim()
  return token || undefined
}

function listWindowTabs(props: { target: BrowserControlWindow }): {
  tabs: BrowserTabInfo[]
} {
  const tabs: BrowserTabInfo[] = []
  props.target.views.forEach((view, id) => {
    if (view.webContents.isDestroyed()) return
    tabs.push({
      id,
      url: view.webContents.getURL(),
      title: view.webContents.getTitle(),
      visible: view.getVisible(),
      bounds: view.getBounds(),
    })
  })
  return { tabs }
}

function resolveTargetView(props: {
  target: BrowserControlWindow
  tabId?: string
}): { tabId: string; view: BrowserControlView } {
  if (props.tabId) {
    const requested = props.target.views.get(props.tabId)
    if (!requested || requested.webContents.isDestroyed())
      throw new Error(`Browser tab "${props.tabId}" is not open.`)
    return { tabId: props.tabId, view: requested }
  }
  const entries = [...props.target.views.entries()].filter(
    ([, view]) => !view.webContents.isDestroyed(),
  )
  if (!entries.length) {
    throw new Error(
      'No Browser panel tab is currently open in Agent Center. Open the Browser panel in the workspace first.',
    )
  }
  const visible = entries.find(([, view]) => {
    const bounds = view.getBounds()
    return view.getVisible() && bounds.width > 0 && bounds.height > 0
  })
  const chosen = visible ?? entries[entries.length - 1]
  return { tabId: chosen[0], view: chosen[1] }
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

function buildSnapshotScript(props: { maxTextLength: number }): string {
  return `(() => {
    const maxTextLength = ${JSON.stringify(props.maxTextLength)};
    const cssEscape = (value) => {
      if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value);
      return String(value).replace(/[^a-zA-Z0-9_-]/g, '\\\\$&');
    };
    const buildSelector = (el) => {
      if (el.id) return '#' + cssEscape(el.id);
      const testId = el.getAttribute('data-testid');
      if (testId) return '[data-testid="' + testId.replace(/"/g, '\\\\"') + '"]';
      const parts = [];
      let current = el;
      while (current && current.nodeType === 1 && parts.length < 5) {
        let part = current.tagName.toLowerCase();
        const name = current.getAttribute('name');
        if (name && ['input', 'textarea', 'select', 'button'].includes(part)) {
          part += '[name="' + name.replace(/"/g, '\\\\"') + '"]';
          parts.unshift(part);
          break;
        }
        const parent = current.parentElement;
        if (parent) {
          const siblings = Array.from(parent.children).filter((child) => child.tagName === current.tagName);
          if (siblings.length > 1) {
            part += ':nth-of-type(' + (siblings.indexOf(current) + 1) + ')';
          }
        }
        parts.unshift(part);
        current = parent;
      }
      return parts.join(' > ');
    };
    const nodes = Array.from(
      document.querySelectorAll(
        'a, button, input, textarea, select, [role="button"], [role="link"], [role="textbox"], [role="tab"], [role="checkbox"], [role="radio"], [contenteditable="true"]'
      )
    );
    const interactive = [];
    for (const el of nodes) {
      if (interactive.length >= 120) break;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      const text = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 120);
      interactive.push({
        index: interactive.length,
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute('type') || undefined,
        role: el.getAttribute('role') || undefined,
        text: text || undefined,
        placeholder: el.getAttribute('placeholder') || undefined,
        ariaLabel: el.getAttribute('aria-label') || undefined,
        name: el.getAttribute('name') || undefined,
        id: el.id || undefined,
        href: el.getAttribute('href') || undefined,
        value: typeof el.value === 'string' ? el.value.slice(0, 120) : undefined,
        disabled: Boolean(el.disabled || el.getAttribute('aria-disabled') === 'true'),
        selector: buildSelector(el),
        rect: {
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          centerX: Math.round(rect.x + rect.width / 2),
          centerY: Math.round(rect.y + rect.height / 2),
        },
      });
    }
    const rawText = (document.body?.innerText || '').replace(/\\n{3,}/g, '\\n\\n').trim();
    return {
      url: window.location.href,
      title: document.title,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        scrollX: Math.round(window.scrollX),
        scrollY: Math.round(window.scrollY),
      },
      text: rawText.slice(0, maxTextLength),
      textTruncated: rawText.length > maxTextLength,
      interactive,
    };
  })()`
}

async function resolveSelectorCenter(props: {
  webContents: BrowserControlWebContents
  selector: string
}): Promise<{ x: number; y: number }> {
  const result = (await props.webContents.executeJavaScript(
    `(() => {
      const el = document.querySelector(${JSON.stringify(props.selector)});
      if (!el) return { found: false };
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const rect = el.getBoundingClientRect();
      return {
        found: true,
        x: Math.round(rect.x + rect.width / 2),
        y: Math.round(rect.y + rect.height / 2),
      };
    })()`,
    true,
  )) as { found?: boolean; x?: number; y?: number } | null
  if (!result?.found || typeof result.x !== 'number' || typeof result.y !== 'number') {
    throw new Error(`Element not found for selector: ${props.selector}`)
  }
  return { x: result.x, y: result.y }
}

async function executeBrowserAction(props: {
  target: BrowserControlWindow
  payload: Record<string, unknown>
}): Promise<Record<string, unknown>> {
  const action = typeof props.payload.action === 'string' ? props.payload.action : ''
  const requestedTabId =
    typeof props.payload.tabId === 'string' && props.payload.tabId.trim()
      ? props.payload.tabId.trim()
      : undefined

  if (action === 'list_tabs') {
    return listWindowTabs({ target: props.target })
  }

  const resolved = resolveTargetView({
    target: props.target,
    ...(requestedTabId ? { tabId: requestedTabId } : {}),
  })
  const view = resolved.view
  const webContents = view.webContents

  if (action === 'navigate') {
    const rawUrl = typeof props.payload.url === 'string' ? props.payload.url.trim() : ''
    if (!rawUrl) throw new Error('url is required.')
    const parsed = new URL(rawUrl)
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Only http:// and https:// URLs are allowed.')
    }
    const loaded = waitForLoad({ webContents, timeoutMs: 10_000 })
    await webContents.loadURL(parsed.href)
    await loaded
    return {
      tabId: resolved.tabId,
      url: webContents.getURL(),
      title: webContents.getTitle(),
    }
  }

  if (action === 'reload') {
    const loaded = waitForLoad({ webContents, timeoutMs: 10_000 })
    webContents.reload()
    await loaded
    return {
      tabId: resolved.tabId,
      url: webContents.getURL(),
      title: webContents.getTitle(),
    }
  }

  if (action === 'back') {
    const navigated = webContents.navigationHistory.canGoBack()
    if (navigated) {
      const loaded = waitForLoad({ webContents, timeoutMs: 5_000 })
      webContents.navigationHistory.goBack()
      await loaded
    }
    return {
      tabId: resolved.tabId,
      navigated,
      url: webContents.getURL(),
      title: webContents.getTitle(),
    }
  }

  if (action === 'forward') {
    const navigated = webContents.navigationHistory.canGoForward()
    if (navigated) {
      const loaded = waitForLoad({ webContents, timeoutMs: 5_000 })
      webContents.navigationHistory.goForward()
      await loaded
    }
    return {
      tabId: resolved.tabId,
      navigated,
      url: webContents.getURL(),
      title: webContents.getTitle(),
    }
  }

  if (action === 'screenshot') {
    const image = await webContents.capturePage()
    const png = image.toPNG()
    const imageSize = image.getSize()
    const bounds = view.getBounds()
    return {
      tabId: resolved.tabId,
      url: webContents.getURL(),
      title: webContents.getTitle(),
      width: bounds.width || imageSize.width,
      height: bounds.height || imageSize.height,
      imageWidth: imageSize.width,
      imageHeight: imageSize.height,
      mimeType: 'image/png',
      dataBase64: png.toString('base64'),
    }
  }

  if (action === 'snapshot') {
    const rawMax = Number(props.payload.maxTextLength)
    const maxTextLength =
      Number.isFinite(rawMax) && rawMax >= 200 ? Math.min(Math.round(rawMax), 30_000) : 8_000
    const snapshot = (await webContents.executeJavaScript(
      buildSnapshotScript({ maxTextLength }),
      true,
    )) as Record<string, unknown>
    return { tabId: resolved.tabId, snapshot }
  }

  if (action === 'click') {
    const selector =
      typeof props.payload.selector === 'string' && props.payload.selector.trim()
        ? props.payload.selector.trim()
        : undefined
    const coords = selector
      ? await resolveSelectorCenter({ webContents, selector })
      : {
          x: Math.round(Number(props.payload.x)),
          y: Math.round(Number(props.payload.y)),
        }
    if (!Number.isFinite(coords.x) || !Number.isFinite(coords.y)) {
      throw new Error('Provide either a CSS selector or numeric x and y coordinates.')
    }
    const button =
      props.payload.button === 'right' || props.payload.button === 'middle'
        ? props.payload.button
        : 'left'
    const rawCount = Number(props.payload.clickCount)
    const clickCount = Number.isFinite(rawCount) && rawCount >= 1 ? Math.min(rawCount, 3) : 1
    webContents.sendInputEvent({ type: 'mouseMove', x: coords.x, y: coords.y })
    webContents.sendInputEvent({
      type: 'mouseDown',
      x: coords.x,
      y: coords.y,
      button,
      clickCount,
    })
    webContents.sendInputEvent({
      type: 'mouseUp',
      x: coords.x,
      y: coords.y,
      button,
      clickCount,
    })
    return {
      tabId: resolved.tabId,
      x: coords.x,
      y: coords.y,
      ...(selector ? { selector } : {}),
    }
  }

  if (action === 'type') {
    const text = typeof props.payload.text === 'string' ? props.payload.text : ''
    const selector =
      typeof props.payload.selector === 'string' && props.payload.selector.trim()
        ? props.payload.selector.trim()
        : undefined
    const clear = Boolean(props.payload.clear)
    const submit = Boolean(props.payload.submit)
    if (selector) {
      const focused = (await webContents.executeJavaScript(
        `(() => {
          const el = document.querySelector(${JSON.stringify(selector)});
          if (!el) return false;
          el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
          el.focus();
          if (${JSON.stringify(clear)} && 'value' in el) {
            const proto = Object.getPrototypeOf(el);
            const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
            if (descriptor && descriptor.set) descriptor.set.call(el, '');
            else el.value = '';
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          }
          return true;
        })()`,
        true,
      )) as boolean
      if (!focused) throw new Error(`Element not found for selector: ${selector}`)
    }
    if (text) await webContents.insertText(text)
    if (submit) {
      webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })
      webContents.sendInputEvent({ type: 'char', keyCode: 'Return' })
      webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })
    }
    return {
      tabId: resolved.tabId,
      typedLength: text.length,
      submitted: submit,
      ...(selector ? { selector } : {}),
    }
  }

  if (action === 'press_key') {
    const key = typeof props.payload.key === 'string' ? props.payload.key.trim() : ''
    if (!key) throw new Error('key is required.')
    const modifiers = Array.isArray(props.payload.modifiers)
      ? props.payload.modifiers.filter((item): item is string => typeof item === 'string')
      : undefined
    webContents.sendInputEvent({
      type: 'keyDown',
      keyCode: key,
      ...(modifiers?.length ? { modifiers } : {}),
    })
    if (key.length === 1 || key === 'Return' || key === 'Enter') {
      webContents.sendInputEvent({
        type: 'char',
        keyCode: key,
        ...(modifiers?.length ? { modifiers } : {}),
      })
    }
    webContents.sendInputEvent({
      type: 'keyUp',
      keyCode: key,
      ...(modifiers?.length ? { modifiers } : {}),
    })
    return { tabId: resolved.tabId, key }
  }

  if (action === 'scroll') {
    const bounds = view.getBounds()
    const x = Number.isFinite(Number(props.payload.x))
      ? Math.round(Number(props.payload.x))
      : Math.max(1, Math.round((bounds.width || 800) / 2))
    const y = Number.isFinite(Number(props.payload.y))
      ? Math.round(Number(props.payload.y))
      : Math.max(1, Math.round((bounds.height || 600) / 2))
    const deltaX = Number.isFinite(Number(props.payload.deltaX))
      ? Math.round(Number(props.payload.deltaX))
      : 0
    const deltaY = Number.isFinite(Number(props.payload.deltaY))
      ? Math.round(Number(props.payload.deltaY))
      : -400
    webContents.sendInputEvent({
      type: 'mouseWheel',
      x,
      y,
      deltaX,
      deltaY,
    })
    return { tabId: resolved.tabId, x, y, deltaX, deltaY }
  }

  if (action === 'eval') {
    const expression =
      typeof props.payload.expression === 'string' ? props.payload.expression : ''
    if (!expression.trim()) throw new Error('expression is required.')
    const result = await webContents.executeJavaScript(expression, true)
    return { tabId: resolved.tabId, result }
  }

  if (action === 'wait') {
    const selector =
      typeof props.payload.selector === 'string' && props.payload.selector.trim()
        ? props.payload.selector.trim()
        : undefined
    const started = Date.now()
    if (selector) {
      const rawTimeout = Number(props.payload.timeoutMs)
      const timeoutMs =
        Number.isFinite(rawTimeout) && rawTimeout > 0
          ? Math.min(Math.round(rawTimeout), MAX_WAIT_MS)
          : DEFAULT_WAIT_TIMEOUT_MS
      const deadline = started + timeoutMs
      const check = async (): Promise<boolean> => {
        const found = await webContents.executeJavaScript(
          `Boolean(document.querySelector(${JSON.stringify(selector)}))`,
          true,
        )
        if (found) return true
        if (Date.now() >= deadline) return false
        await new Promise((resolve) => setTimeout(resolve, 150))
        return check()
      }
      const matched = await check()
      return {
        tabId: resolved.tabId,
        selector,
        matched,
        waitedMs: Date.now() - started,
      }
    }
    const rawMs = Number(props.payload.ms)
    const ms =
      Number.isFinite(rawMs) && rawMs >= 0 ? Math.min(Math.round(rawMs), MAX_WAIT_MS) : 500
    await new Promise((resolve) => setTimeout(resolve, ms))
    return { tabId: resolved.tabId, waitedMs: Date.now() - started }
  }

  throw new Error(`Unsupported browser action: "${action}".`)
}

/**
 * Localhost HTTP bridge running inside the Electron main process so spawned
 * agent MCP servers can inspect and drive the project's Browser panel tabs
 * without exposing raw CDP or crossing project windows.
 */
export function createBrowserControlServer(props: {
  resolveWindow: (props: { token: string }) => BrowserControlWindow | undefined
}): {
  start: () => Promise<{ url: string; port: number }>
  close: () => Promise<void>
} {
  let server: Server | undefined

  const handleRequest = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    const token = readBearerToken({ request })
    if (!token) {
      sendJson({ response, status: 401, body: { error: 'Missing bearer token.' } })
      return
    }
    const target = props.resolveWindow({ token })
    if (!target || target.isDestroyed()) {
      sendJson({ response, status: 403, body: { error: 'Invalid or expired browser session.' } })
      return
    }
    try {
      if (request.method === 'GET' && request.url === '/tabs') {
        sendJson({
          response,
          status: 200,
          body: listWindowTabs({ target }),
        })
        return
      }
      if (request.method === 'POST' && request.url === '/action') {
        const payload = await readJsonBody({ request })
        const result = await executeBrowserAction({ target, payload })
        sendJson({ response, status: 200, body: result })
        return
      }
      sendJson({ response, status: 404, body: { error: 'Not found.' } })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      sendJson({ response, status: 400, body: { error: message } })
    }
  }

  return {
    start: () =>
      new Promise((resolve, reject) => {
        if (server) {
          const address = server.address() as AddressInfo
          resolve({ url: `http://127.0.0.1:${address.port}`, port: address.port })
          return
        }
        const next = createServer((request, response) => {
          void handleRequest(request, response)
        })
        next.on('error', reject)
        next.listen(0, '127.0.0.1', () => {
          server = next
          const address = next.address() as AddressInfo
          resolve({ url: `http://127.0.0.1:${address.port}`, port: address.port })
        })
      }),
    close: () =>
      new Promise((resolve) => {
        if (!server) {
          resolve()
          return
        }
        const active = server
        server = undefined
        active.close(() => resolve())
      }),
  }
}
