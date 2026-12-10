import assert from 'node:assert/strict'
import test from 'node:test'

import { prepareRuntimeCapabilities } from '../src/server/agents/agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'

test('Codex approves only the handoff server tools, since its turns never prompt', async () => {
  const server = (name: string) => ({
    name,
    command: '/usr/local/bin/node',
    args: ['/srv/mcp.cjs'],
    env: {},
  })
  const codex = await prepareRuntimeCapabilities({
    runtime: 'codex',
    capabilities: {
      mcpServers: [server('agent-center-handoffs'), server('agent-center-browser')],
      promptAddenda: [],
    },
  })
  const approvals = codex.launch.cliArgs.filter((arg) =>
    arg.includes('default_tools_approval_mode'),
  )
  assert.deepEqual(approvals, [
    'mcp_servers.agent_center_handoffs.default_tools_approval_mode="approve"',
  ])
})
