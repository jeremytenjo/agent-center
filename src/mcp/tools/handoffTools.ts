import { createConnection } from 'node:net'

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'

import {
  handoffToolDefinitions,
  type HandoffToolRole,
} from '../../schemas/handoffTools.schema'

type ToolResult = { isError?: true; content: { type: 'text'; text: string }[] }

/** Sends one tool call to the Agent Center runtime that issued this server's credential. */
function callRuntime(props: {
  socketPath: string
  credential: string
  tool: string
  input: unknown
}): Promise<{ ok: boolean; result?: unknown; error?: { message?: string } }> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(props.socketPath)
    let buffer = ''
    socket.setEncoding('utf8')
    socket.setTimeout(60_000, () =>
      socket.destroy(new Error('Agent Center did not answer.')),
    )
    socket.on('error', (error) =>
      reject(
        new Error(
          (error as NodeJS.ErrnoException).code === 'ENOENT' ||
            (error as NodeJS.ErrnoException).code === 'ECONNREFUSED'
            ? 'The Agent Center runtime that started this conversation is not running. Try again in the next turn.'
            : error.message,
        ),
      ),
    )
    socket.on('data', (chunk: string) => {
      buffer += chunk
    })
    socket.on('end', () => {
      try {
        resolve(JSON.parse(buffer.trim()))
      } catch {
        reject(new Error('Agent Center returned an unreadable answer.'))
      }
    })
    socket.write(
      `${JSON.stringify({ credential: props.credential, tool: props.tool, input: props.input })}\n`,
    )
  })
}

/**
 * Registers the handoff tools of one role. The role only decides which tools
 * are listed; the runtime checks the role, ownership, and authorization of
 * every call from the credential, whatever this process claims.
 */
export function registerHandoffTools(props: {
  server: McpServer
  role: HandoffToolRole
  socketPath: string
  readCredential: () => string
}): void {
  handoffToolDefinitions
    .filter((tool) => tool.role === props.role)
    .forEach((tool) => {
      props.server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: tool.input.shape,
          ...(tool.name.endsWith('_get') ||
          tool.name.endsWith('_list') ||
          tool.name === 'handoff_get_assignment' ||
          tool.name === 'handoff_get_evidence'
            ? { annotations: { readOnlyHint: true } }
            : {}),
        },
        async (args: Record<string, unknown>): Promise<ToolResult> => {
          try {
            const answer = await callRuntime({
              socketPath: props.socketPath,
              credential: props.readCredential(),
              tool: tool.name,
              input: args ?? {},
            })
            if (!answer.ok)
              return {
                isError: true,
                content: [
                  {
                    type: 'text',
                    text: answer.error?.message ?? 'The handoff tool failed.',
                  },
                ],
              }
            return {
              content: [
                { type: 'text', text: JSON.stringify(answer.result ?? null, null, 2) },
              ],
            }
          } catch (error) {
            return {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: error instanceof Error ? error.message : String(error),
                },
              ],
            }
          }
        },
      )
    })
}
