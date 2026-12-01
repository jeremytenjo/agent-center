import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'

import { createBrowserPanelServer } from './createBrowserServer/createBrowserServer'

const bridgeUrl = process.env.AGENT_CENTER_BROWSER_CONTROL_URL?.trim()
const bridgeToken = process.env.AGENT_CENTER_BROWSER_CONTROL_TOKEN?.trim()
const agentId = process.env.AGENT_CENTER_BROWSER_AGENT_ID?.trim()

if (!bridgeUrl || !bridgeToken) {
  process.stderr.write(
    'Agent Center Browser MCP server requires AGENT_CENTER_BROWSER_CONTROL_URL and AGENT_CENTER_BROWSER_CONTROL_TOKEN.\n',
  )
  process.exit(1)
}

async function main(): Promise<void> {
  const { server } = createBrowserPanelServer({
    bridgeUrl: bridgeUrl!,
    bridgeToken: bridgeToken!,
    ...(agentId ? { agentId } : {}),
  })
  const transport = new StdioServerTransport()
  await server.connect(transport)

  const shutdown = async (): Promise<void> => {
    await server.close()
    process.exit(0)
  }

  process.on('SIGINT', () => void shutdown())
  process.on('SIGTERM', () => void shutdown())
}

void main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
