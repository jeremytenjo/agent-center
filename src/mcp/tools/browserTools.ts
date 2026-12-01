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
      ...(props.params ?? {}),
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

const tabId = z
  .string()
  .optional()
  .describe('Optional tabId from browser_list_tabs. Defaults to your current tab.')
const ref = z
  .string()
  .optional()
  .describe('Element ref from browser_snapshot or browser_find, e.g. e42.')
const selector = z
  .string()
  .optional()
  .describe('CSS selector, only when no ref fits. Prefer refs.')
const point = {
  x: z
    .number()
    .describe('Viewport X in CSS pixels, as browser_screenshot shows the page.'),
  y: z.number().describe('Viewport Y in CSS pixels.'),
}

type BrowserToolDefinition = {
  name: string
  action: string
  title: string
  description: string
  inputSchema: ZodRawShape
  readOnly?: boolean
  format?: (props: { data: BrowserBridgeResponse }) => { content: ToolContent[] }
}

/**
 * The browser tools an agent gets. This list is the allowlist: the control
 * server accepts nothing else, and nothing here runs code outside the page.
 */
export const BROWSER_TOOLS: BrowserToolDefinition[] = [
  {
    name: 'browser_list_tabs',
    action: 'list_tabs',
    title: 'List Browser panel tabs',
    description:
      'List the Browser panel tabs you can use: tabs you opened (access "own") and tabs the user opened (access "shared"). Tabs other agents opened are not listed. "current" marks the tab your calls use when you pass no tabId.',
    inputSchema: {},
    readOnly: true,
  },
  {
    name: 'browser_open_tab',
    action: 'open_tab',
    title: 'Open a Browser panel tab',
    description:
      'Open a new Browser panel tab of your own at an http:// or https:// URL. It becomes your current tab and other agents cannot use it. Prefer this over taking over a tab the user is working in.',
    inputSchema: { url: z.string().describe('http:// or https:// URL to open.') },
  },
  {
    name: 'browser_close_tab',
    action: 'close_tab',
    title: 'Close a Browser panel tab',
    description:
      'Close a tab you opened with browser_open_tab. Tabs the user opened stay open.',
    inputSchema: { tabId },
  },
  {
    name: 'browser_navigate',
    action: 'navigate',
    title: 'Navigate Browser panel',
    description:
      'Load an http:// or https:// URL in your current (or the given) Browser panel tab.',
    inputSchema: {
      url: z.string().describe('Target http:// or https:// URL to load.'),
      tabId,
    },
  },
  {
    name: 'browser_go_back',
    action: 'back',
    title: 'Go back in Browser panel',
    description: 'Go back one page in the tab history.',
    inputSchema: { tabId },
  },
  {
    name: 'browser_go_forward',
    action: 'forward',
    title: 'Go forward in Browser panel',
    description: 'Go forward one page in the tab history.',
    inputSchema: { tabId },
  },
  {
    name: 'browser_reload',
    action: 'reload',
    title: 'Reload Browser panel',
    description: 'Reload the tab.',
    inputSchema: { tabId },
  },
  {
    name: 'browser_snapshot',
    action: 'snapshot',
    title: 'Accessibility snapshot of a Browser panel tab',
    description:
      'Read the page as an accessibility outline: roles, names, values, and states, with a ref (e.g. [ref=e42]) on every element you can act on. Pass those refs to browser_click, browser_type, browser_fill_form, browser_select_option, and browser_hover. Long pages are cut; use browser_find for the rest. Take a new snapshot after the page changes; old refs can go stale.',
    inputSchema: {
      tabId,
      maxChars: z
        .number()
        .int()
        .min(2_000)
        .max(60_000)
        .optional()
        .describe('Maximum characters of outline to return (default 24000).'),
    },
    readOnly: true,
    format: snapshotResult,
  },
  {
    name: 'browser_find',
    action: 'find',
    title: 'Find elements in a Browser panel tab',
    description:
      'Search the whole accessibility outline (including what browser_snapshot cut) for text, a role, or a name. Returns the matching lines with their refs.',
    inputSchema: {
      query: z
        .string()
        .describe('Text to look for, case-insensitive, e.g. "Sign in" or "textbox".'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe('Maximum matches (default 30).'),
      tabId,
    },
    readOnly: true,
  },
  {
    name: 'browser_screenshot',
    action: 'screenshot',
    title: 'Screenshot Browser panel',
    description:
      'Capture a PNG of the tab as it is rendered, with its URL, title, and viewport size. Works for tabs that are not in front. Use it to check layout and visuals; use browser_snapshot to find elements.',
    inputSchema: { tabId },
    readOnly: true,
    format: screenshotResult,
  },
  {
    name: 'browser_click',
    action: 'click',
    title: 'Click in Browser panel',
    description:
      'Click an element by ref (scrolled into view first). Without a ref, pass x and y to click a position, for canvases and maps.',
    inputSchema: {
      ref,
      selector,
      x: z
        .number()
        .optional()
        .describe('Viewport X in CSS pixels, when there is no ref.'),
      y: z
        .number()
        .optional()
        .describe('Viewport Y in CSS pixels, when there is no ref.'),
      button: z.enum(['left', 'middle', 'right']).optional(),
      clickCount: z
        .number()
        .int()
        .min(1)
        .max(3)
        .optional()
        .describe('2 for a double click.'),
      tabId,
    },
  },
  {
    name: 'browser_hover',
    action: 'hover',
    title: 'Hover in Browser panel',
    description: 'Move the pointer over an element, e.g. to open a menu or tooltip.',
    inputSchema: { ref, selector, tabId },
  },
  {
    name: 'browser_type',
    action: 'type',
    title: 'Type into Browser panel',
    description:
      'Type text into an element by ref, or into the focused element when no ref is given. clear replaces the current content.',
    inputSchema: {
      text: z.string().describe('Text to type.'),
      ref,
      selector,
      clear: z
        .boolean()
        .optional()
        .describe('Replace the current content instead of appending.'),
      submit: z.boolean().optional().describe('Press Enter after typing.'),
      tabId,
    },
  },
  {
    name: 'browser_fill_form',
    action: 'fill_form',
    title: 'Fill a form in Browser panel',
    description:
      'Fill several fields in one call. Text fields are replaced, checkboxes and radios are set to the boolean value, and native selects pick the option by value or label.',
    inputSchema: {
      fields: z
        .array(
          z.object({
            ref: z.string().describe('Element ref from browser_snapshot.'),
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
    title: 'Select an option in Browser panel',
    description:
      'Select options of a native <select> by value or visible label. For custom dropdowns, click them and then click the option.',
    inputSchema: {
      ref,
      selector,
      values: z.array(z.string()).min(1).describe('Values or labels to select.'),
      tabId,
    },
  },
  {
    name: 'browser_press_key',
    action: 'press_key',
    title: 'Press key in Browser panel',
    description:
      'Press a key or combination in the focused element, e.g. Enter, Escape, Tab, ArrowDown, Backspace, a, Shift+Tab, Meta+a.',
    inputSchema: {
      key: z
        .string()
        .describe('Key name, character, or combination such as Control+Enter.'),
      modifiers: z.array(z.enum(['shift', 'control', 'alt', 'meta'])).optional(),
      tabId,
    },
  },
  {
    name: 'browser_scroll',
    action: 'mouse_wheel',
    title: 'Scroll Browser panel',
    description:
      'Turn the mouse wheel at a position (default: the middle of the tab). Positive deltaY scrolls down, negative scrolls up.',
    inputSchema: {
      deltaX: z.number().optional().describe('Horizontal delta (default 0).'),
      deltaY: z.number().optional().describe('Vertical delta (default 400, down).'),
      x: z.number().optional(),
      y: z.number().optional(),
      tabId,
    },
  },
  {
    name: 'browser_mouse_move_xy',
    action: 'mouse_move_xy',
    title: 'Move the pointer in Browser panel',
    description:
      'Move the pointer to a position, for what has no element ref (canvas, map, drawing).',
    inputSchema: { ...point, tabId },
  },
  {
    name: 'browser_mouse_click_xy',
    action: 'mouse_click_xy',
    title: 'Click a position in Browser panel',
    description: 'Click a position, for what has no element ref (canvas, map, drawing).',
    inputSchema: {
      ...point,
      button: z.enum(['left', 'middle', 'right']).optional(),
      clickCount: z.number().int().min(1).max(3).optional(),
      tabId,
    },
  },
  {
    name: 'browser_mouse_drag_xy',
    action: 'mouse_drag_xy',
    title: 'Drag in Browser panel',
    description: 'Press the left button at one position, move to another, and release.',
    inputSchema: {
      startX: z.number(),
      startY: z.number(),
      endX: z.number(),
      endY: z.number(),
      tabId,
    },
  },
  {
    name: 'browser_wait',
    action: 'wait_for',
    title: 'Wait in Browser panel',
    description:
      'Wait until text appears (text), text disappears (textGone), an element exists (ref or selector), or, with none of those, for ms milliseconds.',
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
    name: 'browser_console_messages',
    action: 'console_messages',
    title: 'Console messages of a Browser panel tab',
    description:
      'Console output and uncaught errors of the tab since you first used it. Use it to see why a page does not work.',
    inputSchema: {
      onlyErrors: z.boolean().optional(),
      limit: z
        .number()
        .int()
        .min(1)
        .max(300)
        .optional()
        .describe('Newest entries to return (default 100).'),
      clear: z.boolean().optional().describe('Forget the returned entries afterwards.'),
      tabId,
    },
    readOnly: true,
  },
  {
    name: 'browser_network_requests',
    action: 'network_requests',
    title: 'Network requests of a Browser panel tab',
    description:
      'Requests the current page made since it loaded: method, URL, status, type, and failure reason.',
    inputSchema: {
      filter: z.string().optional().describe('Only URLs containing this text.'),
      onlyFailed: z
        .boolean()
        .optional()
        .describe('Only failed requests and HTTP errors.'),
      limit: z.number().int().min(1).max(300).optional(),
      tabId,
    },
    readOnly: true,
  },
  {
    name: 'browser_handle_dialog',
    action: 'handle_dialog',
    title: 'Answer a dialog in Browser panel',
    description:
      'Accept or dismiss the alert, confirm, prompt, or beforeunload dialog blocking the tab. Results of other calls mention an open dialog.',
    inputSchema: {
      accept: z.boolean().describe('true to accept, false to dismiss.'),
      promptText: z.string().optional().describe('Text to enter into a prompt dialog.'),
      tabId,
    },
  },
  {
    name: 'browser_eval',
    action: 'eval',
    title: 'Evaluate JavaScript in Browser panel',
    description:
      'Evaluate a JavaScript expression in the page and return its JSON-serializable result. Prefer snapshot refs for interaction.',
    inputSchema: {
      expression: z.string().describe('JavaScript expression to evaluate in the page.'),
      tabId,
    },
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
          const params = Object.fromEntries(
            Object.entries(args ?? {}).filter(([, value]) => value !== undefined),
          )
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            ...(props.agentId ? { agentId: props.agentId } : {}),
            action: tool.action,
            params,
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
