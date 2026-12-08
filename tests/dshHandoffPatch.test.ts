import assert from 'node:assert/strict'
import { readFile, rm } from 'node:fs/promises'
import test from 'node:test'

import { parse } from 'yaml'

import { writeDshPatch } from '../src/server/agents/turnEngine/writeDshPatch/writeDshPatch'
import type { AgentModelConfig } from '../src/schemas/agentModel.schema'

test('the DeepSeek harness patch carries the handoff MCP server exactly', async () => {
  const server = {
    name: 'agent-center-handoffs',
    command: '/Applications/Agent Center.app/Contents/MacOS/Agent Center',
    args: ['/path with space/handoffMcp.cjs'],
    env: {
      ELECTRON_RUN_AS_NODE: '1',
      AGENT_CENTER_HANDOFF_SOCKET: '/tmp/ac runtime/h.sock',
      AGENT_CENTER_HANDOFF_CREDENTIAL_FILE: '/tmp/cred "quoted": file',
      AGENT_CENTER_HANDOFF_ROLE: 'implementation',
    },
  }
  const { directory, file } = await writeDshPatch({
    root: '/repo',
    model: { model: 'deepseek-flash' } as AgentModelConfig,
    browserAgentId: 'conversation-1',
    additionalServers: [server],
    plugin: 'agent-context',
    directoryPrefix: 'ac-dsh-handoff-',
  })
  try {
    const patch = parse(await readFile(file, 'utf8')) as {
      insert?: { id: string; name: string; config?: Record<string, unknown> }[]
    }[]
    const inserted = patch.flatMap((entry) => entry.insert ?? [])
    const handoff = inserted.find((entry) => entry.id === 'agent-center-handoffs-mcp')
    assert.ok(handoff, 'no handoff MCP client in the patch')
    assert.equal(handoff.name, '@deepseek-ai/dsh-mcp-client')
    assert.deepEqual(handoff.config, {
      transport: 'stdio',
      serverName: server.name,
      command: server.command,
      args: server.args,
      env: server.env,
    })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
