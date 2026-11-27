import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

type BrowserBridgeResponse = Record<string, unknown> & { error?: string }

async function callBrowserBridge(props: {
  url: string
  token: string
  action: string
  params?: Record<string, unknown>
}): Promise<BrowserBridgeResponse> {
  const response = await fetch(`${props.url}/action`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${props.token}`,
      'content-type': 'application/json',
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

function textResult(props: { data: unknown }): {
  content: { type: 'text'; text: string }[]
} {
  return {
    content: [{ type: 'text', text: JSON.stringify(props.data, null, 2) }],
  }
}

function errorResult(props: { error: unknown }): {
  isError: true
  content: { type: 'text'; text: string }[]
} {
  const message = props.error instanceof Error ? props.error.message : String(props.error)
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
  }
}

async function runBrowserTool(props: {
  run: () => Promise<{
    content: (
      | { type: 'text'; text: string }
      | { type: 'image'; data: string; mimeType: string }
    )[]
  }>
}): Promise<{
  isError?: true
  content: (
    | { type: 'text'; text: string }
    | { type: 'image'; data: string; mimeType: string }
  )[]
}> {
  try {
    return await props.run()
  } catch (error) {
    return errorResult({ error })
  }
}

export function registerBrowserTools(props: {
  server: McpServer
  bridgeUrl: string
  bridgeToken: string
}): void {
  props.server.registerTool(
    'browser_list_tabs',
    {
      title: 'List Browser panel tabs',
      description:
        'List all open tabs in the Agent Center Browser panel, including their tabId, URL, title, visibility, and viewport bounds.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () =>
      runBrowserTool({
        run: async () => {
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            action: 'list_tabs',
          })
          return textResult({ data })
        },
      }),
  )

  props.server.registerTool(
    'browser_navigate',
    {
      title: 'Navigate Browser panel',
      description:
        'Navigate the active (or specified) Agent Center Browser panel tab to an http:// or https:// URL.',
      inputSchema: {
        url: z.string().describe('Target http:// or https:// URL to load.'),
        tabId: z.string().optional().describe('Optional tabId from browser_list_tabs.'),
      },
    },
    async (args) =>
      runBrowserTool({
        run: async () => {
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            action: 'navigate',
            params: {
              url: args.url,
              ...(args.tabId ? { tabId: args.tabId } : {}),
            },
          })
          return textResult({ data })
        },
      }),
  )

  props.server.registerTool(
    'browser_reload',
    {
      title: 'Reload Browser panel',
      description: 'Reload the active (or specified) Agent Center Browser panel tab.',
      inputSchema: {
        tabId: z.string().optional().describe('Optional tabId from browser_list_tabs.'),
      },
    },
    async (args) =>
      runBrowserTool({
        run: async () => {
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            action: 'reload',
            params: args.tabId ? { tabId: args.tabId } : undefined,
          })
          return textResult({ data })
        },
      }),
  )

  props.server.registerTool(
    'browser_go_back',
    {
      title: 'Go back in Browser panel',
      description: 'Navigate back in the active (or specified) Browser panel tab history.',
      inputSchema: {
        tabId: z.string().optional(),
      },
    },
    async (args) =>
      runBrowserTool({
        run: async () => {
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            action: 'back',
            params: args.tabId ? { tabId: args.tabId } : undefined,
          })
          return textResult({ data })
        },
      }),
  )

  props.server.registerTool(
    'browser_go_forward',
    {
      title: 'Go forward in Browser panel',
      description: 'Navigate forward in the active (or specified) Browser panel tab history.',
      inputSchema: {
        tabId: z.string().optional(),
      },
    },
    async (args) =>
      runBrowserTool({
        run: async () => {
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            action: 'forward',
            params: args.tabId ? { tabId: args.tabId } : undefined,
          })
          return textResult({ data })
        },
      }),
  )

  props.server.registerTool(
    'browser_screenshot',
    {
      title: 'Screenshot Browser panel',
      description:
        'Capture a PNG screenshot of the active (or specified) Agent Center Browser panel tab, along with its URL, title, and viewport dimensions.',
      inputSchema: {
        tabId: z.string().optional().describe('Optional tabId from browser_list_tabs.'),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      runBrowserTool({
        run: async () => {
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            action: 'screenshot',
            params: args.tabId ? { tabId: args.tabId } : undefined,
          })
          const imageBase64 = typeof data.dataBase64 === 'string' ? data.dataBase64 : ''
          const mimeType =
            typeof data.mimeType === 'string' ? data.mimeType : 'image/png'
          const metadata = {
            tabId: data.tabId,
            url: data.url,
            title: data.title,
            width: data.width,
            height: data.height,
            imageWidth: data.imageWidth,
            imageHeight: data.imageHeight,
          }
          return {
            content: [
              { type: 'text', text: JSON.stringify(metadata, null, 2) },
              ...(imageBase64
                ? [{ type: 'image' as const, data: imageBase64, mimeType }]
                : []),
            ],
          }
        },
      }),
  )

  props.server.registerTool(
    'browser_snapshot',
    {
      title: 'Inspect Browser panel DOM snapshot',
      description:
        'Return the visible text, viewport size, and interactive elements (with CSS selectors and bounding boxes) of the active Browser panel tab.',
      inputSchema: {
        tabId: z.string().optional(),
        maxTextLength: z
          .number()
          .int()
          .min(200)
          .max(30_000)
          .optional()
          .describe('Maximum characters of page text to include (default 8000).'),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      runBrowserTool({
        run: async () => {
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            action: 'snapshot',
            params: {
              ...(args.tabId ? { tabId: args.tabId } : {}),
              ...(typeof args.maxTextLength === 'number'
                ? { maxTextLength: args.maxTextLength }
                : {}),
            },
          })
          return textResult({ data })
        },
      }),
  )

  props.server.registerTool(
    'browser_click',
    {
      title: 'Click in Browser panel',
      description:
        'Click an element in the Browser panel by CSS selector (scrolls into view first) or by viewport x/y coordinates.',
      inputSchema: {
        selector: z
          .string()
          .optional()
          .describe('CSS selector to click. Preferred when available from browser_snapshot.'),
        x: z.number().optional().describe('Viewport X coordinate in CSS pixels.'),
        y: z.number().optional().describe('Viewport Y coordinate in CSS pixels.'),
        button: z.enum(['left', 'middle', 'right']).optional(),
        clickCount: z.number().int().min(1).max(3).optional(),
        tabId: z.string().optional(),
      },
    },
    async (args) =>
      runBrowserTool({
        run: async () => {
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            action: 'click',
            params: {
              ...(args.selector ? { selector: args.selector } : {}),
              ...(typeof args.x === 'number' ? { x: args.x } : {}),
              ...(typeof args.y === 'number' ? { y: args.y } : {}),
              ...(args.button ? { button: args.button } : {}),
              ...(typeof args.clickCount === 'number'
                ? { clickCount: args.clickCount }
                : {}),
              ...(args.tabId ? { tabId: args.tabId } : {}),
            },
          })
          return textResult({ data })
        },
      }),
  )

  props.server.registerTool(
    'browser_type',
    {
      title: 'Type into Browser panel',
      description:
        'Type text into the currently focused element or a specified CSS selector in the Browser panel.',
      inputSchema: {
        text: z.string().describe('Text to type.'),
        selector: z
          .string()
          .optional()
          .describe('Optional CSS selector to focus before typing.'),
        clear: z
          .boolean()
          .optional()
          .describe('Clear the input value before typing (requires selector).'),
        submit: z
          .boolean()
          .optional()
          .describe('Press Enter after typing.'),
        tabId: z.string().optional(),
      },
    },
    async (args) =>
      runBrowserTool({
        run: async () => {
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            action: 'type',
            params: {
              text: args.text,
              ...(args.selector ? { selector: args.selector } : {}),
              ...(typeof args.clear === 'boolean' ? { clear: args.clear } : {}),
              ...(typeof args.submit === 'boolean' ? { submit: args.submit } : {}),
              ...(args.tabId ? { tabId: args.tabId } : {}),
            },
          })
          return textResult({ data })
        },
      }),
  )

  props.server.registerTool(
    'browser_press_key',
    {
      title: 'Press key in Browser panel',
      description:
        'Send a keyboard key press (e.g. Enter, Return, Escape, Tab, Backspace, ArrowDown) to the Browser panel.',
      inputSchema: {
        key: z.string().describe('Key name or character, e.g. Return, Escape, Tab, a.'),
        modifiers: z
          .array(z.enum(['shift', 'control', 'alt', 'meta']))
          .optional()
          .describe('Optional modifier keys.'),
        tabId: z.string().optional(),
      },
    },
    async (args) =>
      runBrowserTool({
        run: async () => {
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            action: 'press_key',
            params: {
              key: args.key,
              ...(args.modifiers?.length ? { modifiers: args.modifiers } : {}),
              ...(args.tabId ? { tabId: args.tabId } : {}),
            },
          })
          return textResult({ data })
        },
      }),
  )

  props.server.registerTool(
    'browser_scroll',
    {
      title: 'Scroll Browser panel',
      description:
        'Scroll the Browser panel. Negative deltaY scrolls down; positive deltaY scrolls up.',
      inputSchema: {
        deltaX: z.number().optional().describe('Horizontal scroll delta (default 0).'),
        deltaY: z
          .number()
          .optional()
          .describe('Vertical scroll delta (default -400 to scroll down).'),
        x: z.number().optional(),
        y: z.number().optional(),
        tabId: z.string().optional(),
      },
    },
    async (args) =>
      runBrowserTool({
        run: async () => {
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            action: 'scroll',
            params: {
              ...(typeof args.deltaX === 'number' ? { deltaX: args.deltaX } : {}),
              ...(typeof args.deltaY === 'number' ? { deltaY: args.deltaY } : {}),
              ...(typeof args.x === 'number' ? { x: args.x } : {}),
              ...(typeof args.y === 'number' ? { y: args.y } : {}),
              ...(args.tabId ? { tabId: args.tabId } : {}),
            },
          })
          return textResult({ data })
        },
      }),
  )

  props.server.registerTool(
    'browser_eval',
    {
      title: 'Evaluate JavaScript in Browser panel',
      description:
        'Execute a JavaScript expression inside the active Browser panel page and return its JSON-serializable result.',
      inputSchema: {
        expression: z.string().describe('JavaScript expression to evaluate in the page.'),
        tabId: z.string().optional(),
      },
    },
    async (args) =>
      runBrowserTool({
        run: async () => {
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            action: 'eval',
            params: {
              expression: args.expression,
              ...(args.tabId ? { tabId: args.tabId } : {}),
            },
          })
          return textResult({ data })
        },
      }),
  )

  props.server.registerTool(
    'browser_wait',
    {
      title: 'Wait in Browser panel',
      description:
        'Wait for a CSS selector to appear in the Browser panel or wait for a short duration in milliseconds.',
      inputSchema: {
        selector: z.string().optional().describe('CSS selector to wait for.'),
        timeoutMs: z.number().int().min(100).max(10_000).optional(),
        ms: z.number().int().min(0).max(10_000).optional(),
        tabId: z.string().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      runBrowserTool({
        run: async () => {
          const data = await callBrowserBridge({
            url: props.bridgeUrl,
            token: props.bridgeToken,
            action: 'wait',
            params: {
              ...(args.selector ? { selector: args.selector } : {}),
              ...(typeof args.timeoutMs === 'number' ? { timeoutMs: args.timeoutMs } : {}),
              ...(typeof args.ms === 'number' ? { ms: args.ms } : {}),
              ...(args.tabId ? { tabId: args.tabId } : {}),
            },
          })
          return textResult({ data })
        },
      }),
  )
}
