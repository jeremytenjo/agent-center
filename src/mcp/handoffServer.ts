import { readFileSync } from 'node:fs'

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'

import { registerHandoffTools } from './tools/handoffTools'

/**
 * The handoff tools for one Agent Center conversation. The runtime that
 * started the conversation passes the socket it serves and a file holding the
 * conversation's credential; the credential is read per call and never
 * printed, so a revoked credential stops working immediately.
 */
const socketPath = process.env.AGENT_CENTER_HANDOFF_SOCKET?.trim()
const credentialFile = process.env.AGENT_CENTER_HANDOFF_CREDENTIAL_FILE?.trim()
const role = process.env.AGENT_CENTER_HANDOFF_ROLE?.trim()

if (!socketPath || !credentialFile || (role !== 'manager' && role !== 'implementation')) {
  process.stderr.write(
    'The Agent Center handoff MCP server is started by Agent Center for one conversation.\n',
  )
  process.exit(1)
}

async function main(): Promise<void> {
  const server = new McpServer(
    { name: 'agent-center-handoffs', version: '0.1.0' },
    {
      instructions:
        role === 'manager'
          ? 'Coordinate implementation work for initiatives the user authorized in Agent Center. Dispatching returns immediately; reports arrive later as new messages in this conversation.'
          : 'Read the handoff assigned to this conversation and submit its structured implementation report once, before ending your turn.',
    },
  )
  registerHandoffTools({
    server,
    role: role as 'manager' | 'implementation',
    socketPath: socketPath!,
    readCredential: () => {
      try {
        return readFileSync(credentialFile!, 'utf8').trim()
      } catch {
        throw new Error(
          'This conversation’s handoff tools were turned off (for example, it was archived). They return with its next turn if it is still eligible.',
        )
      }
    },
  })
  await server.connect(new StdioServerTransport())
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
