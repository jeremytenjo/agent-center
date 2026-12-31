import type {
  BrowserControlView,
  BrowserControlWebContents,
  BrowserControlWindow,
} from '../browserControlTypes'

import type { AgentTabScope } from '../createAgentTabScope/createAgentTabScope'
import type { TabDebugger } from '../createTabDebugger/createTabDebugger'

import { resolveBackendNodeId } from './utils/resolveElement/resolveElement'
import {
  openTabs,
  listScopedTabs,
  resolveTab,
} from './utils/scopedBrowserTabs/scopedBrowserTabs'

import { runPageAction } from './runPageAction/runPageAction'
import { runInputAction } from './runInputAction/runInputAction'
import { runUploadAction } from './runUploadAction/runUploadAction'
import {
  readString,
  readNumber,
  readWebUrl,
  waitForLoad,
} from './browserActionArgs/browserActionArgs'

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
  'upload_file',
  'press_key',
  'scroll',
  'mouse_wheel',
  'mouse_move_xy',
  'mouse_click_xy',
  'mouse_drag_xy',
  'eval',
  'close_tab',
])
const DEFAULT_WAIT_TIMEOUT_MS = 5_000
const MAX_WAIT_MS = 10_000

/** Every action the control server accepts. */
export const BROWSER_ACTIONS = ['list_tabs', 'open_tab', ...TAB_ACTIONS]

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

  const page = await runPageAction(props)
  if (page) return page
  const input = await runInputAction(props)
  if (input) return input
  const upload = await runUploadAction(props)
  if (upload) return upload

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
    props.target.onAgentAction?.({ tabId })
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

  if (action === 'focus_tab') {
    const resolved = resolveTab({
      target: props.target,
      scope: props.scope,
      agentId: props.agentId,
      ...(readString({ value: props.payload.tabId })
        ? { tabId: readString({ value: props.payload.tabId }) }
        : {}),
    })
    props.target.onAgentAction?.({ tabId: resolved.tabId })
    const state = props.target.focusTab
      ? await props.target.focusTab({ tabId: resolved.tabId })
      : {
          visible: resolved.view.getVisible(),
          bounds: resolved.view.getBounds(),
        }
    return {
      tabId: resolved.tabId,
      url: resolved.view.webContents.getURL(),
      title: resolved.view.webContents.getTitle(),
      visible: state.visible,
      bounds: state.bounds,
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

  if (acting) {
    tab.beginAgentAction()
    props.target.onAgentAction?.({ tabId: resolved.tabId })
  }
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
