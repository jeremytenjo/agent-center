import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

import { askAgentCenter } from '../modules/agentCenterGuide/core/askAgentCenter/askAgentCenter'

/**
 * Answers project agents' questions about Agent Center from its source code.
 * The Agent Center source and the asking project are fixed by the host when it
 * starts the server; a tool input never names a path.
 */
const home = process.env.AGENT_CENTER_HOME?.trim() ?? ''
const projectRoot = process.env.AGENT_CENTER_GUIDE_PROJECT_ROOT?.trim() ?? ''

const server = new McpServer(
  { name: 'agent-center-guide', version: '1.0.0' },
  {
    instructions:
      'Ask what Agent Center can do and how it works with this project. Answers come from the current Agent Center source code.',
  },
)

server.registerTool(
  'ask_agent_center',
  {
    title: 'Ask Agent Center',
    description:
      'Ask a question about Agent Center (Content Studio, posts and publishing, Personal Assistant jobs and schedules, HQ, the feature workflow, agent types, agent-center.config.ts). A read-only agent reads the current Agent Center source and this project, then answers with the source files it relied on. Takes up to a few minutes.',
    inputSchema: {
      question: z
        .string()
        .trim()
        .min(1)
        .max(4000)
        .describe('One complete question, with the context the answer depends on.'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  async ({ question }) => {
    try {
      if (!home || !projectRoot)
        throw new Error('Agent Center did not configure the guide for this project.')
      const { answer } = await askAgentCenter({ question, home, projectRoot })
      return { content: [{ type: 'text', text: answer.slice(0, 60_000) }] }
    } catch (error) {
      return {
        isError: true,
        content: [
          { type: 'text', text: error instanceof Error ? error.message : String(error) },
        ],
      }
    }
  },
)

async function main() {
  await server.connect(new StdioServerTransport())
}

void main()
