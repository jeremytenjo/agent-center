import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'

import { registerBrowserTools } from '../tools/browserTools'

export function createBrowserPanelServer(props: {
  bridgeUrl: string
  bridgeToken: string
  /** Who the tabs are scoped to; agents never see or drive each other's tabs. */
  agentId?: string
}): { server: McpServer } {
  const server = new McpServer(
    { name: 'agent-center-browser', version: '0.1.0' },
    {
      instructions:
        'Use these tools to inspect and interact with the embedded Browser panel in Agent Center instead of launching an external browser. Read pages with browser_snapshot and act on elements by their refs. Calls run one at a time. If a call reports skipped, the user changed that tab: look again before acting.',
      maxToolInputElements: 20_000,
    },
  )

  registerBrowserTools({
    server,
    bridgeUrl: props.bridgeUrl,
    bridgeToken: props.bridgeToken,
    ...(props.agentId ? { agentId: props.agentId } : {}),
  })

  return { server }
}
