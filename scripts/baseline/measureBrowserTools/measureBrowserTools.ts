import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'

import { registerBrowserTools } from '../../../src/mcp/tools/browserTools'

/**
 * Lists the browser MCP tools the way an agent receives them and prints their
 * count and size. Tool declarations are sent with every model request, so this
 * is a fixed cost on every turn of an agent that has the browser.
 * Run with `npx tsx scripts/baseline/measureBrowserTools/measureBrowserTools.ts`.
 */
export async function measureBrowserTools(): Promise<{
  tools: number
  chars: number
  approxTokens: number
}> {
  const server = new McpServer({ name: 'measure', version: '0.0.0' })
  registerBrowserTools({ server, bridgeUrl: 'http://127.0.0.1:1', bridgeToken: 'x' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'measure', version: '0.0.0' })
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
  const { tools } = await client.listTools()
  await client.close()
  await server.close()
  // What a provider declares per tool: name, description, and input schema.
  const declared = tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema,
  }))
  const chars = JSON.stringify(declared).length
  return { tools: tools.length, chars, approxTokens: Math.round(chars / 4) }
}

if (process.argv[1]?.includes('measureBrowserTools')) {
  void measureBrowserTools().then((result) => console.log(JSON.stringify(result)))
}
