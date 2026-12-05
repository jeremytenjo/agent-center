import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { agentModelRuntimeSchema } from '../src/schemas/agentModel.schema'
import {
  appendCapabilityPrompts,
  type AgentCapabilities,
} from '../src/server/agents/agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'
import {
  prepareRuntimeCapabilities,
  runtimeCapabilityAdapters,
} from '../src/server/agents/agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'

test('every declared agent runtime implements capability parity for MCP servers and prompt addenda', async (t) => {
  const tempDirectory = await mkdtemp(join(tmpdir(), 'ac-runtime-parity-'))
  t.after(async () => {
    await rm(tempDirectory, { recursive: true, force: true })
  })

  const emptyCapabilities: AgentCapabilities = {
    mcpServers: [],
    promptAddenda: [],
  }
  const sharedCapabilities: AgentCapabilities = {
    mcpServers: [
      {
        name: 'agent-center-browser',
        command: '/usr/local/bin/node',
        args: ['/app/desktop/.build/browserMcp.cjs'],
        env: {
          AGENT_CENTER_BROWSER_CONTROL_URL: 'http://127.0.0.1:41234',
          AGENT_CENTER_BROWSER_CONTROL_TOKEN: 'browser-token',
        },
      },
      {
        name: 'custom-tools',
        command: '/usr/local/bin/custom-mcp',
        args: ['--stdio'],
        env: { CUSTOM_API_TOKEN: 'custom-secret' },
      },
    ],
    promptAddenda: [
      'Use agent-center-browser for embedded Browser panel actions.',
      'Use custom-tools for custom capability actions.',
    ],
  }

  const composedPrompt = appendCapabilityPrompts({
    basePrompt: 'Base prompt.',
    capabilities: sharedCapabilities,
  }).prompt
  sharedCapabilities.promptAddenda.forEach((note) => {
    assert.ok(composedPrompt.includes(note))
  })

  for (const runtime of agentModelRuntimeSchema.options) {
    assert.ok(
      runtimeCapabilityAdapters[runtime],
      `Missing capability adapter for runtime "${runtime}".`,
    )

    const empty = await prepareRuntimeCapabilities({
      runtime,
      capabilities: emptyCapabilities,
      tempDirectory,
    })
    assert.deepEqual(empty.launch.cliArgs, [])
    assert.deepEqual(empty.launch.dshPatchLines, [])
    assert.equal(empty.launch.mcpConfigFile, undefined)

    const prepared = await prepareRuntimeCapabilities({
      runtime,
      capabilities: sharedCapabilities,
      tempDirectory,
    })
    assert.deepEqual(prepared.launch.promptAddenda, sharedCapabilities.promptAddenda)

    const serializedParts: string[] = [
      ...prepared.launch.cliArgs,
      ...prepared.launch.dshPatchLines,
      JSON.stringify(prepared.launch.mcpServers ?? []),
    ]
    if (prepared.launch.mcpConfigFile) {
      serializedParts.push(await readFile(prepared.launch.mcpConfigFile, 'utf8'))
    }
    const serialized = serializedParts.join('\n')

    assert.ok(
      serialized.includes('/app/desktop/.build/browserMcp.cjs'),
      `${runtime} did not wire agent-center-browser MCP server.`,
    )
    assert.ok(
      serialized.includes('browser-token'),
      `${runtime} did not pass agent-center-browser env vars.`,
    )
    assert.ok(
      serialized.includes('/usr/local/bin/custom-mcp'),
      `${runtime} did not wire additional MCP servers generically.`,
    )
    assert.ok(
      serialized.includes('custom-secret'),
      `${runtime} did not pass additional MCP server env vars.`,
    )
  }
})
