import assert from 'node:assert/strict'
import test from 'node:test'

import { isAgentCenterHandoffTool } from '../src/server/agents/antigravityTurn/antigravityTurn'

const handoffServer = {
  name: 'agent-center-handoffs',
  command: 'node',
  args: [],
  env: {},
}

test('Antigravity runs Agent Center handoff tools without asking, and asks for everything else', () => {
  const mcpServers = [handoffServer]
  assert.equal(
    isAgentCenterHandoffTool({
      title: 'Run mcp_agent-center-handoffs_handoff_get_assignment',
      mcpServers,
    }),
    true,
  )
  assert.equal(
    isAgentCenterHandoffTool({
      title: 'Run mcp_agent-center-handoffs_handoff_submit_report',
      mcpServers,
    }),
    true,
  )
  // Other servers, commands, and look-alike titles still ask.
  for (const title of [
    'Run mcp_agent-center-browser_browser_tabs',
    'Run rm -rf /',
    'Run mcp_agent-center-handoffs_handoff_get_assignment; rm -rf /',
    'Edit mcp_agent-center-handoffs_handoff_submit_report',
  ])
    assert.equal(isAgentCenterHandoffTool({ title, mcpServers }), false, title)
  // A session Agent Center did not give the handoff server never auto-approves.
  assert.equal(
    isAgentCenterHandoffTool({
      title: 'Run mcp_agent-center-handoffs_handoff_get_assignment',
      mcpServers: [],
    }),
    false,
  )
})
