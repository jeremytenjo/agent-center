import { createEventWaiters } from './utils/createEventWaiters/createEventWaiters'

/** The parts of Electron's `webContents.debugger` this module uses. */
export type BrowserControlDebugger = {
  attach: (protocolVersion?: string) => void
  isAttached: () => boolean
  detach: () => void
  sendCommand: (method: string, params?: Record<string, unknown>) => Promise<unknown>
  on: (event: string, listener: (...args: never[]) => void) => unknown
  off: (event: string, listener: (...args: never[]) => void) => unknown
}

/** The parts of Electron's `webContents` this module uses. */
export type TabDebuggerWebContents = {
  debugger: BrowserControlDebugger
  isDestroyed: () => boolean
  setBackgroundThrottling?: (allowed: boolean) => void
  on: (event: string, listener: (...args: never[]) => void) => unknown
  off: (event: string, listener: (...args: never[]) => void) => unknown
}

export type ConsoleEntry = {
  type: string
  text: string
  url?: string
  line?: number
  time: number
}

export type NetworkEntry = {
  method: string
  url: string
  resourceType?: string
  status?: number
  mimeType?: string
  failed?: string
}

export type DialogInfo = {
  type: string
  message: string
  defaultPrompt?: string
}

export type TabDebugger = {
  send: (props: {
    method: string
    params?: Record<string, unknown>
    timeoutMs?: number
  }) => Promise<Record<string, unknown>>
  consoleMessages: () => ConsoleEntry[]
  clearConsole: () => void
  networkRequests: () => NetworkEntry[]
  dialog: () => DialogInfo | undefined
  /** Grows by one each time someone other than an agent acts in the tab. */
  userActivity: () => number
  /** What the last outside activity was, for the agent. */
  lastUserActivity: () => string | undefined
  /** Marks the tab as driven by an agent until `endAgentAction`, plus a short tail for late events. */
  beginAgentAction: () => void
  endAgentAction: () => void
  isAttached: () => boolean
  /** Resolves with the params of the next `method` event, or undefined after `timeoutMs`. */
  waitForEvent: (props: {
    method: string
    timeoutMs: number
  }) => Promise<Record<string, unknown> | undefined>
  dispose: () => void
}

const MAX_CONSOLE_ENTRIES = 300
const MAX_NETWORK_ENTRIES = 300
const DEFAULT_COMMAND_TIMEOUT_MS = 10_000
/** Events this long after an agent action are still the agent's (late paints, redirects, key echoes). */
const AGENT_TAIL_MS = 1_000
const USER_INPUT_TYPES = new Set([
  'mouseDown',
  'rawKeyDown',
  'keyDown',
  'char',
  'touchStart',
])

function describeRemoteValue(props: { value: unknown }): string {
  const item = (props.value ?? {}) as {
    type?: string
    value?: unknown
    description?: string
    unserializableValue?: string
  }
  if (item.value !== undefined)
    return typeof item.value === 'string' ? item.value : JSON.stringify(item.value)
  return item.description ?? item.unserializableValue ?? item.type ?? ''
}

function readNavigation(props: { args: unknown[] }): {
  url: string
  isMainFrame: boolean
  isSameDocument: boolean
} {
  // Electron passes a details object first; older versions passed positional args.
  const details = (props.args[0] ?? {}) as {
    url?: unknown
    isMainFrame?: unknown
    isSameDocument?: unknown
  }
  if (typeof details.url === 'string')
    return {
      url: details.url,
      isMainFrame: details.isMainFrame !== false,
      isSameDocument: details.isSameDocument === true,
    }
  return {
    url: typeof props.args[1] === 'string' ? props.args[1] : '',
    isSameDocument: props.args[2] === true,
    isMainFrame: props.args[3] !== false,
  }
}

/**
 * Attaches the Chrome DevTools Protocol to one Browser panel tab through
 * Electron's own `webContents.debugger`, so no remote debugging port is opened.
 * Records console output, network requests, and JavaScript dialogs, keeps the
 * page rendering while it is hidden (focus emulation, no background
 * throttling), and counts activity that did not come from an agent so the
 * control server can tell an agent the user changed the page.
 */
export function createTabDebugger(props: { webContents: TabDebuggerWebContents }): {
  tab: TabDebugger
} {
  const cdp = props.webContents.debugger
  if (cdp.isAttached())
    throw new Error(
      'Another debugger is attached to this tab. Close its DevTools session and try again.',
    )
  cdp.attach('1.3')

  const { consoleEntries, network, onMessage, dialogState } = createDebugLog()
  const events = createEventWaiters()
  let attached = true
  let userActivity = 0
  let lastUserActivity: string | undefined
  let agentDepth = 0
  let agentUntil = 0
  let agentNavigationPending = false

  const agentActive = (): boolean => agentDepth > 0 || Date.now() < agentUntil
  const noteUser = (description: string): void => {
    userActivity += 1
    lastUserActivity = description
  }
  const send = async (args: {
    method: string
    params?: Record<string, unknown>
    timeoutMs?: number
  }): Promise<Record<string, unknown>> => {
    if (!attached) throw new Error('The debugger is no longer attached to this tab.')
    const timeoutMs = args.timeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new Error(
              dialogState.current
                ? `The page is blocked by a ${dialogState.current.type} dialog ("${dialogState.current.message}"). Use browser_handle_dialog first.`
                : `${args.method} timed out after ${timeoutMs} ms.`,
            ),
          ),
        timeoutMs,
      )
    })
    try {
      const result = await Promise.race([
        cdp.sendCommand(args.method, args.params ?? {}),
        timeout,
      ])
      return (result ?? {}) as Record<string, unknown>
    } finally {
      clearTimeout(timer)
    }
  }
  const enableFocusEmulation = (): void => {
    void send({
      method: 'Emulation.setFocusEmulationEnabled',
      params: { enabled: true },
    }).catch(() => undefined)
  }

  const onDetach = (): void => {
    attached = false
  }
  const onStartNavigation = (...args: unknown[]): void => {
    const navigation = readNavigation({ args })
    if (!navigation.isMainFrame || navigation.isSameDocument) return
    if (agentActive()) agentNavigationPending = true
  }
  const onNavigate = (...args: unknown[]): void => {
    const url = typeof args[1] === 'string' ? args[1] : ''
    network.clear()
    enableFocusEmulation()
    if (agentNavigationPending || agentActive()) {
      agentNavigationPending = false
      return
    }
    noteUser(`the page navigated to ${url || 'another address'}`)
  }
  const onInput = (...args: unknown[]): void => {
    const input = (args[1] ?? {}) as { type?: string }
    if (!input.type || !USER_INPUT_TYPES.has(input.type) || agentActive()) return
    noteUser(
      input.type === 'mouseDown'
        ? 'the user clicked in the page'
        : 'the user typed in the page',
    )
  }

  cdp.on('message', onMessage)
  cdp.on('message', events.onMessage)
  cdp.on('detach', onDetach)
  props.webContents.on(
    'did-start-navigation',
    onStartNavigation as (...args: never[]) => void,
  )
  props.webContents.on('did-navigate', onNavigate as (...args: never[]) => void)
  props.webContents.on('input-event', onInput as (...args: never[]) => void)
  // A hidden tab keeps running timers, animations, and paints for the agent.
  props.webContents.setBackgroundThrottling?.(false)
  ;[
    'Page.enable',
    'Runtime.enable',
    'Log.enable',
    'Network.enable',
    'DOM.enable',
  ].forEach((method) => void send({ method }).catch(() => undefined))
  enableFocusEmulation()

  const tab: TabDebugger = {
    send,
    consoleMessages: () => [...consoleEntries],
    clearConsole: () => {
      consoleEntries.length = 0
    },
    networkRequests: () => [...network.values()],
    dialog: () => dialogState.current,
    userActivity: () => userActivity,
    lastUserActivity: () => lastUserActivity,
    beginAgentAction: () => {
      agentDepth += 1
    },
    endAgentAction: () => {
      agentDepth = Math.max(0, agentDepth - 1)
      agentUntil = Date.now() + AGENT_TAIL_MS
    },
    isAttached: () => attached && !props.webContents.isDestroyed(),
    waitForEvent: events.waitFor,
    dispose: () => {
      cdp.off('message', onMessage)
      cdp.off('message', events.onMessage)
      cdp.off('detach', onDetach)
      if (props.webContents.isDestroyed()) return
      props.webContents.off(
        'did-start-navigation',
        onStartNavigation as (...args: never[]) => void,
      )
      props.webContents.off('did-navigate', onNavigate as (...args: never[]) => void)
      props.webContents.off('input-event', onInput as (...args: never[]) => void)
      if (attached) {
        attached = false
        try {
          cdp.detach()
        } catch {
          /* Already detached. */
        }
      }
    },
  }
  return { tab }
}

function createDebugLog() {
  const consoleEntries: ConsoleEntry[] = []
  const network = new Map<string, NetworkEntry>()
  const dialogState: { current?: DialogInfo } = {}
  const pushConsole = (entry: ConsoleEntry): void => {
    consoleEntries.push(entry)
    if (consoleEntries.length > MAX_CONSOLE_ENTRIES)
      consoleEntries.splice(0, consoleEntries.length - MAX_CONSOLE_ENTRIES)
  }
  const onMessage = (...args: never[]): void => {
    const method = args[1] as unknown as string
    const params = (args[2] ?? {}) as unknown as Record<string, unknown>
    if (method === 'Runtime.consoleAPICalled') {
      const frame = (
        (params.stackTrace as { callFrames?: { url?: string; lineNumber?: number }[] })
          ?.callFrames ?? []
      )[0]
      pushConsole({
        type: String(params.type ?? 'log'),
        text: ((params.args as unknown[]) ?? [])
          .map((value) => describeRemoteValue({ value }))
          .join(' '),
        ...(frame?.url ? { url: frame.url } : {}),
        ...(typeof frame?.lineNumber === 'number' ? { line: frame.lineNumber + 1 } : {}),
        time: Date.now(),
      })
      return
    }
    if (method === 'Runtime.exceptionThrown') {
      const details = (params.exceptionDetails ?? {}) as {
        text?: string
        url?: string
        lineNumber?: number
        exception?: { description?: string }
      }
      pushConsole({
        type: 'error',
        text: details.exception?.description ?? details.text ?? 'Uncaught exception',
        ...(details.url ? { url: details.url } : {}),
        ...(typeof details.lineNumber === 'number'
          ? { line: details.lineNumber + 1 }
          : {}),
        time: Date.now(),
      })
      return
    }
    if (method === 'Log.entryAdded') {
      const entry = (params.entry ?? {}) as {
        level?: string
        text?: string
        url?: string
        lineNumber?: number
      }
      pushConsole({
        type: entry.level ?? 'log',
        text: entry.text ?? '',
        ...(entry.url ? { url: entry.url } : {}),
        ...(typeof entry.lineNumber === 'number' ? { line: entry.lineNumber + 1 } : {}),
        time: Date.now(),
      })
      return
    }
    if (method === 'Network.requestWillBeSent') {
      const request = (params.request ?? {}) as { method?: string; url?: string }
      const requestId = String(params.requestId ?? '')
      if (!requestId || !request.url || request.url.startsWith('data:')) return
      network.set(requestId, {
        method: request.method ?? 'GET',
        url: request.url,
        ...(typeof params.type === 'string' ? { resourceType: params.type } : {}),
      })
      if (network.size > MAX_NETWORK_ENTRIES) {
        const oldest = network.keys().next().value
        if (oldest !== undefined) network.delete(oldest)
      }
      return
    }
    if (method === 'Network.responseReceived') {
      const entry = network.get(String(params.requestId ?? ''))
      const response = (params.response ?? {}) as { status?: number; mimeType?: string }
      if (!entry) return
      if (typeof response.status === 'number') entry.status = response.status
      if (response.mimeType) entry.mimeType = response.mimeType
      return
    }
    if (method === 'Network.loadingFailed') {
      const entry = network.get(String(params.requestId ?? ''))
      if (entry) entry.failed = String(params.errorText ?? 'failed')
      return
    }
    if (method === 'Page.javascriptDialogOpening') {
      dialogState.current = {
        type: String(params.type ?? 'alert'),
        message: String(params.message ?? ''),
        ...(typeof params.defaultPrompt === 'string' && params.defaultPrompt
          ? { defaultPrompt: params.defaultPrompt }
          : {}),
      }
      return
    }
    if (method === 'Page.javascriptDialogClosed') dialogState.current = undefined
  }
  return { consoleEntries, network, onMessage, dialogState }
}
