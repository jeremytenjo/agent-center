import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { z } from 'zod'

import type { agentModelRuntimeSchema } from '../../../../schemas/agentModel.schema'
import { HANDOFF_MCP_SERVER_NAME } from '../../../../modules/handoffs/server/handoffCapability/handoffCapability'
import { GUIDE_MCP_SERVER_NAME } from '../../../../modules/agentCenterGuide/server/guideCapability/guideCapability'
import {
  resolveAgentCapabilities,
  type AgentCapabilities,
  type AgentMcpServerSpec,
} from '../resolveAgentCapabilities/resolveAgentCapabilities'

export type AgentRuntime = z.infer<typeof agentModelRuntimeSchema>

export type RuntimeCapabilityLaunch = {
  cliArgs: string[]
  mcpConfigFile?: string
  mcpServers?: AgentMcpServerSpec[]
  dshPatchLines: string[]
  promptAddenda: string[]
}

export type RuntimeCapabilityAdapter = {
  runtime: AgentRuntime
  prepare: (props: {
    capabilities: AgentCapabilities
    tempDirectory?: string
  }) => Promise<{ launch: RuntimeCapabilityLaunch }>
}

function tomlString(props: { value: string }): string {
  return JSON.stringify(props.value)
}

function codexServerKey(props: { name: string }): string {
  return props.name.replace(/[^A-Za-z0-9_]/g, '_')
}

function formatCodexMcpArgs(props: { servers: AgentMcpServerSpec[] }): {
  args: string[]
} {
  const args: string[] = []
  props.servers.forEach((server) => {
    const key = `mcp_servers.${codexServerKey({ name: server.name })}`
    const envEntries = Object.entries(server.env)
      .map(([envKey, envValue]) => `${envKey} = ${tomlString({ value: envValue })}`)
      .join(', ')
    args.push(
      '-c',
      `${key}.command=${tomlString({ value: server.command })}`,
      '-c',
      `${key}.args=[${server.args.map((arg) => tomlString({ value: arg })).join(', ')}]`,
      '-c',
      `${key}.env={ ${envEntries} }`,
    )
    // Codex turns run with approvalPolicy never, which rejects any MCP call
    // that needs approval. Agent Center's handoff tools are bound to this
    // conversation by its credential and only read its assignment or record
    // its report, and the guide only reads code, so they are approved; every
    // other server keeps Codex's rule.
    if (server.name === HANDOFF_MCP_SERVER_NAME || server.name === GUIDE_MCP_SERVER_NAME)
      args.push('-c', `${key}.default_tools_approval_mode="approve"`)
    // A guide answer runs an agent over the code, past Codex's 60-second default.
    if (server.name === GUIDE_MCP_SERVER_NAME)
      args.push('-c', `${key}.tool_timeout_sec=600`)
  })
  return { args }
}

function formatDshMcpPatchLines(props: { servers: AgentMcpServerSpec[] }): {
  lines: string[]
} {
  const lines: string[] = []
  props.servers.forEach((server) => {
    lines.push(
      `    - id: ${server.name}-mcp`,
      '      name: "@deepseek-ai/dsh-mcp-client"',
      '      config:',
      '        transport: "stdio"',
      `        serverName: ${JSON.stringify(server.name)}`,
      `        command: ${JSON.stringify(server.command)}`,
      `        args: ${JSON.stringify(server.args)}`,
      '        env:',
      ...Object.entries(server.env).map(
        ([envKey, envValue]) => `          ${envKey}: ${JSON.stringify(envValue)}`,
      ),
    )
  })
  return { lines }
}

/**
 * Exhaustive adapter map keyed by `AgentModelConfig['runtime']`. Adding a new
 * runtime to `agentModelRuntimeSchema` requires implementing an entry here so
 * every runtime automatically inherits all Agent Center capabilities.
 */
export const runtimeCapabilityAdapters: Record<AgentRuntime, RuntimeCapabilityAdapter> = {
  antigravity: {
    runtime: 'antigravity',
    prepare: async (props) => ({
      launch: {
        cliArgs: [],
        mcpServers: props.capabilities.mcpServers,
        dshPatchLines: [],
        promptAddenda: props.capabilities.promptAddenda,
      },
    }),
  },
  claude: {
    runtime: 'claude',
    prepare: async (props) => {
      if (!props.capabilities.mcpServers.length || !props.tempDirectory) {
        return {
          launch: {
            cliArgs: [],
            dshPatchLines: [],
            promptAddenda: props.capabilities.promptAddenda,
          },
        }
      }
      const mcpServers: Record<
        string,
        { command: string; args: string[]; env: Record<string, string> }
      > = {}
      props.capabilities.mcpServers.forEach((server) => {
        mcpServers[server.name] = {
          command: server.command,
          args: server.args,
          env: server.env,
        }
      })
      const file = join(props.tempDirectory, 'agent-center-mcp-config.json')
      await writeFile(file, JSON.stringify({ mcpServers }, null, 2), { mode: 0o600 })
      return {
        launch: {
          cliArgs: ['--mcp-config', file],
          mcpConfigFile: file,
          dshPatchLines: [],
          promptAddenda: props.capabilities.promptAddenda,
        },
      }
    },
  },
  codex: {
    runtime: 'codex',
    prepare: async (props) => {
      const { args } = formatCodexMcpArgs({ servers: props.capabilities.mcpServers })
      return {
        launch: {
          cliArgs: args,
          dshPatchLines: [],
          promptAddenda: props.capabilities.promptAddenda,
        },
      }
    },
  },
  dsh: {
    runtime: 'dsh',
    prepare: async (props) => {
      const { lines } = formatDshMcpPatchLines({ servers: props.capabilities.mcpServers })
      return {
        launch: {
          cliArgs: [],
          dshPatchLines: lines,
          promptAddenda: props.capabilities.promptAddenda,
        },
      }
    },
  },
}

export async function prepareRuntimeCapabilities(props: {
  runtime: AgentRuntime
  capabilities?: AgentCapabilities
  tempDirectory?: string
  env?: NodeJS.ProcessEnv
  home?: string
  execPath?: string
  browserAgentId?: string
  additionalServers?: AgentMcpServerSpec[]
}): Promise<{
  capabilities: AgentCapabilities
  launch: RuntimeCapabilityLaunch
}> {
  const capabilities =
    props.capabilities ??
    resolveAgentCapabilities({
      ...(props.env ? { env: props.env } : {}),
      ...(props.home ? { home: props.home } : {}),
      ...(props.execPath ? { execPath: props.execPath } : {}),
      ...(props.browserAgentId ? { browserAgentId: props.browserAgentId } : {}),
      ...(props.additionalServers ? { additionalServers: props.additionalServers } : {}),
    }).capabilities
  const adapter = runtimeCapabilityAdapters[props.runtime]
  const { launch } = await adapter.prepare({
    capabilities,
    ...(props.tempDirectory ? { tempDirectory: props.tempDirectory } : {}),
  })
  return { capabilities, launch }
}
