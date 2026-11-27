import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'

import { registerBrowserTools } from '../tools/browserTools'

export function createBrowserPanelServer(props: {
  bridgeUrl: string
  bridgeToken: string
}): { server: McpServer } {
  const server = new McpServer(
    { name: 'agent-center-browser', version: '0.1.0' },
    {
      instructions:
        'Use these tools to inspect and interact with the embedded Browser panel in Agent Center directly instead of launching an external browser.',
      maxToolInputElements: 20_000,
    },
  )

  registerBrowserTools({
    server,
    bridgeUrl: props.bridgeUrl,
    bridgeToken: props.bridgeToken,
  })

  return { server }
}
