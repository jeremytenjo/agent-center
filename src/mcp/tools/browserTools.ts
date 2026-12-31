import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z, type ZodRawShape } from 'zod'

type BrowserBridgeResponse = Record<string, unknown> & { error?: string }

type ToolContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }

type ToolResult = { isError?: true; content: ToolContent[] }

/** The header the control server scopes tabs by; see `BROWSER_AGENT_HEADER` in the desktop bridge. */
const AGENT_HEADER = 'x-agent-center-agent'

async function callBrowserBridge(props: {
  url: string
  token: string
  agentId?: string
  action: string
  params?: Record<string, unknown>
}): Promise<BrowserBridgeResponse> {
  const response = await fetch(`${props.url}/action`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${props.token}`,
      'content-type': 'application/json',
      ...(props.agentId ? { [AGENT_HEADER]: props.agentId } : {}),
    },
    body: JSON.stringify({
      action: props.action,
      ...props.params,
    }),
  })
  const parsed = (await response.json().catch(() => ({}))) as BrowserBridgeResponse
  if (!response.ok) {
    throw new Error(
      typeof parsed.error === 'string' && parsed.error
        ? parsed.error
        : `Browser bridge returned HTTP ${response.status}.`,
    )
  }
  return parsed
}

function textResult(props: { data: unknown }): { content: ToolContent[] } {
  return {
    content: [{ type: 'text', text: JSON.stringify(props.data, null, 2) }],
  }
}

function snapshotResult(props: { data: BrowserBridgeResponse }): {
  content: ToolContent[]
} {
  if (props.data.skipped || typeof props.data.snapshot !== 'string')
    return textResult({ data: props.data })
  const dialog = props.data.dialog as { type?: string; message?: string } | undefined
  const header = [
    `Tab: ${String(props.data.tabId ?? '')}`,
    `URL: ${String(props.data.url ?? '')}`,
    `Title: ${String(props.data.title ?? '')}`,
    ...(dialog
      ? [
          `Open ${dialog.type ?? ''} dialog: ${dialog.message ?? ''} (use browser_handle_dialog)`,
        ]
      : []),
  ]
  return {
    content: [{ type: 'text', text: `${header.join('\n')}\n\n${props.data.snapshot}` }],
  }
}

function screenshotResult(props: { data: BrowserBridgeResponse }): {
  content: ToolContent[]
} {
  if (props.data.skipped) return textResult({ data: props.data })
  const imageBase64 =
    typeof props.data.dataBase64 === 'string' ? props.data.dataBase64 : ''
  const mimeType =
    typeof props.data.mimeType === 'string' ? props.data.mimeType : 'image/png'
  const metadata = {
    tabId: props.data.tabId,
    url: props.data.url,
    title: props.data.title,
    width: props.data.width,
    height: props.data.height,
    imageWidth: props.data.imageWidth,
    imageHeight: props.data.imageHeight,
    ...(props.data.dialog ? { dialog: props.data.dialog } : {}),
  }
  return {
    content: [
      { type: 'text', text: JSON.stringify(metadata, null, 2) },
      ...(imageBase64 ? [{ type: 'image' as const, data: imageBase64, mimeType }] : []),
    ],
  }
}

// Shared fields. Every tool declaration is sent with every model request, so
// descriptions stay short and repeated fields say as little as they can.
const tabId = z.string().optional().describe('Default: your current tab.')
const ref = z.string().optional().describe('Element ref from browser_snapshot, e.g. e42.')
const selector = z.string().optional().describe('CSS selector, only when no ref fits.')
const button = z.enum(['left', 'middle', 'right']).optional()
const clickCount = z.number().int().min(1).max(3).optional().describe('2 = double click.')

type BridgeCall = { action: string; params: Record<string, unknown> }

type BrowserToolDefinition = {
  name: string
  /** The control-server action, when the tool maps to exactly one. */
  action?: string
  /** For a tool family: picks the control-server action from the arguments. */
  route?: (args: Record<string, unknown>) => BridgeCall
  title: string
  description: string
  inputSchema: ZodRawShape
  readOnly?: boolean
  format?: (props: { data: BrowserBridgeResponse }) => { content: ToolContent[] }
}

/** Moves a family's `action` argument out of the params it forwards. */
function routeBy(props: { actions: Record<string, string>; fallback: string }) {
  return (args: Record<string, unknown>): BridgeCall => {
    const { action, ...params } = args
    const chosen = props.actions[String(action ?? props.fallback)]
    if (!chosen) throw new Error(`Unknown action "${String(action)}".`)
    return { action: chosen, params }
  }
}

/**
 * The browser tools an agent gets. Related calls are grouped into one tool with
 * an `action` argument (tabs, history, pointer, logs) so the declarations the
 * model reads every turn stay small. Each tool still maps to the control
 * server's own actions, which remain the allowlist: the server accepts nothing
 * else, and nothing here runs code outside the page.
 */
export const BROWSER_TOOLS: BrowserToolDefinition[] = [
  {
    name: 'browser_tabs',
    route: routeBy({
      actions: {
        list: 'list_tabs',
        open: 'open_tab',
        close: 'close_tab',
        focus: 'focus_tab',
      },
      fallback: 'list',
    }),
    title: 'Browser panel tabs',
    description:
      'list: tabs you can use, yours ("own") and the user\'s ("shared"); "current" is the default for calls without tabId. Call list first: when a tab already shows the site you need, use it by tabId instead of opening a duplicate. open: a new tab of your own at url, which becomes current; only when no listed tab fits. focus: reveal and activate a tab (and its Browser panel if hidden) so it has visible bounds for clicking. close: a tab you opened.',
    inputSchema: {
      action: z
        .enum(['list', 'open', 'close', 'focus'])
        .optional()
        .describe('Default list.'),
      url: z.string().optional().describe('http(s) URL, for open.'),
      tabId,
    },
  },
  {
    name: 'browser_navigate',
    route: (args) => {
      const { action, ...params } = args
      const history: Record<string, string> = {
        back: 'back',
        forward: 'forward',
        reload: 'reload',
      }
      if (action && action !== 'url') {
        const chosen = history[String(action)]
        if (!chosen) throw new Error(`Unknown action "${String(action)}".`)
        return { action: chosen, params }
      }
      return { action: 'navigate', params }
    },
    title: 'Navigate Browser panel',
    description: 'Load an http(s) url in the tab, or go back, forward, or reload.',
    inputSchema: {
      url: z.string().optional(),
      action: z
        .enum(['url', 'back', 'forward', 'reload'])
        .optional()
        .describe('Default url.'),
      tabId,
    },
  },
  {
    name: 'browser_snapshot',
    action: 'snapshot',
    title: 'Accessibility snapshot',
    description:
      'Read the page as an accessibility outline with a ref (e.g. [ref=e42]) on every element you can act on. Long pages are cut; use browser_find for the rest. Snapshot again after the page changes; old refs can go stale.',
    inputSchema: {
      tabId,
      maxChars: z
        .number()
        .int()
        .min(2_000)
        .max(60_000)
        .optional()
        .describe('Default 24000.'),
    },
    readOnly: true,
    format: snapshotResult,
  },
  {
    name: 'browser_find',
    action: 'find',
    title: 'Find elements',
    description:
      'Search the whole outline, including what browser_snapshot cut, for text, a role, or a name (case-insensitive). Returns matching lines with refs.',
    inputSchema: {
      query: z.string(),
      limit: z.number().int().min(1).max(100).optional().describe('Default 30.'),
      tabId,
    },
    readOnly: true,
  },
  {
    name: 'browser_screenshot',
    action: 'screenshot',
    title: 'Screenshot',
    description:
      'PNG of the tab as rendered, also when it is not in front. For layout and visuals; use browser_snapshot to find elements.',
    inputSchema: { tabId },
    readOnly: true,
    format: screenshotResult,
  },
  {
    name: 'browser_click',
    action: 'click',
    title: 'Click',
    description:
      'Click an element by ref, or a viewport position x, y in CSS pixels (canvas, map).',
    inputSchema: {
      ref,
      selector,
      x: z.number().optional(),
      y: z.number().optional(),
      button,
      clickCount,
      tabId,
    },
  },
  {
    name: 'browser_hover',
    action: 'hover',
    title: 'Hover',
    description: 'Move the pointer over an element, e.g. to open a menu or tooltip.',
    inputSchema: { ref, selector, tabId },
  },
  {
    name: 'browser_type',
    action: 'type',
    title: 'Type',
    description: 'Type into an element by ref, or into the focused element.',
    inputSchema: {
      text: z.string(),
      ref,
      selector,
      clear: z.boolean().optional().describe('Replace the content.'),
      submit: z.boolean().optional().describe('Press Enter after.'),
      tabId,
    },
  },
  {
    name: 'browser_fill_form',
    action: 'fill_form',
    title: 'Fill a form',
    description:
      'Fill several fields in one call: text is replaced, checkboxes and radios take a boolean, native selects take a value or label.',
    inputSchema: {
      fields: z
        .array(
          z.object({
            ref: z.string(),
            type: z
              .enum(['textbox', 'checkbox', 'radio', 'combobox'])
              .optional()
              .describe('Default textbox.'),
            value: z.union([z.string(), z.boolean()]),
          }),
        )
        .min(1)
        .max(50),
      tabId,
    },
  },
  {
    name: 'browser_select_option',
    action: 'select_option',
    title: 'Select an option',
    description:
      'Pick options of a native <select> by value or label. For custom dropdowns, click instead.',
    inputSchema: { ref, selector, values: z.array(z.string()).min(1), tabId },
  },
  {
    name: 'browser_upload_file',
    action: 'upload_file',
    title: 'Upload files',
    description:
      'Upload local files in one call, without the native file picker: ref is the upload button, drop zone or file input. Never open the picker to upload.',
    inputSchema: {
      paths: z.array(z.string()).min(1).max(20).describe('Absolute file paths.'),
      ref,
      selector,
      tabId,
    },
  },
  {
    name: 'browser_press_key',
    action: 'press_key',
    title: 'Press a key',
    description:
      'Press a key or combination in the focused element, e.g. Enter, Shift+Tab, Meta+a.',
    inputSchema: {
      key: z.string(),
      modifiers: z.array(z.enum(['shift', 'control', 'alt', 'meta'])).optional(),
      tabId,
    },
  },
  {
    name: 'browser_mouse',
    route: routeBy({
      actions: { scroll: 'mouse_wheel', move: 'mouse_move_xy', drag: 'mouse_drag_xy' },
      fallback: 'scroll',
    }),
    title: 'Pointer',
    description:
      'Viewport positions in CSS pixels, for what has no ref. scroll: wheel at x, y (default the middle) by deltaX/deltaY (default 400 down). move: pointer to x, y. drag: left button from startX, startY to endX, endY.',
    inputSchema: {
      action: z.enum(['scroll', 'move', 'drag']).optional().describe('Default scroll.'),
      x: z.number().optional(),
      y: z.number().optional(),
      deltaX: z.number().optional(),
      deltaY: z.number().optional(),
      startX: z.number().optional(),
      startY: z.number().optional(),
      endX: z.number().optional(),
      endY: z.number().optional(),
      tabId,
    },
  },
  {
    name: 'browser_wait',
    action: 'wait_for',
    title: 'Wait',
    description:
      'Wait until text appears, textGone disappears, or ref/selector exists; with none of those, wait ms.',
    inputSchema: {
      text: z.string().optional(),
      textGone: z.string().optional(),
      ref,
      selector,
      timeoutMs: z
        .number()
        .int()
        .min(100)
        .max(10_000)
        .optional()
        .describe('Default 5000.'),
      ms: z.number().int().min(0).max(10_000).optional(),
      tabId,
    },
    readOnly: true,
  },
  {
    name: 'browser_logs',
    route: routeBy({
      actions: { console: 'console_messages', network: 'network_requests' },
      fallback: 'console',
    }),
    title: 'Console and network logs',
    description:
      'Why a page misbehaves. console: output and uncaught errors since you first used the tab. network: requests since the page loaded, with status and failure reason.',
    inputSchema: {
      action: z.enum(['console', 'network']).optional().describe('Default console.'),
      onlyErrors: z.boolean().optional().describe('console: errors only.'),
      clear: z.boolean().optional().describe('console: forget returned entries.'),
      filter: z.string().optional().describe('network: URLs containing this.'),
      onlyFailed: z
        .boolean()
        .optional()
        .describe('network: failures and HTTP errors only.'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(300)
        .optional()
        .describe('Newest entries (default 100).'),
      tabId,
    },
    readOnly: true,
  },
  {
    name: 'browser_handle_dialog',
    action: 'handle_dialog',
    title: 'Answer a dialog',
    description:
      'Accept or dismiss the dialog blocking the tab (alert, confirm, prompt, beforeunload).',
    inputSchema: {
      accept: z.boolean(),
      promptText: z.string().optional(),
      tabId,
    },
  },
  {
    name: 'browser_eval',
    action: 'eval',
    title: 'Evaluate JavaScript',
    description:
      'Evaluate a page expression and return its JSON result. Prefer refs for interaction.',
    inputSchema: { expression: z.string(), tabId },
  },
]

export function registerBrowserTools(props: {
  server: McpServer
  bridgeUrl: string
  bridgeToken: string
  agentId?: string
}): void {
  BROWSER_TOOLS.forEach((tool) => {
    props.server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        ...(tool.readOnly ? { annotations: { readOnlyHint: true } } : {}),
      },
      async (args: Record<string, unknown>): Promise<ToolResult> => {
        try {
          const defined = Object.fromEntries(
            Object.entries(args ?? {}).filter(([, value]) => value !== undefined),
          )
          const call: BridgeCall = tool.route
            ? tool.route(defined)
            : { action: tool.action ?? '', params: defined }
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            ...(props.agentId ? { agentId: props.agentId } : {}),
            action: call.action,
            params: call.params,
          })
          return (tool.format ?? textResult)({ data })
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          return { isError: true, content: [{ type: 'text', text: message }] }
        }
      },
    )
  })
}
