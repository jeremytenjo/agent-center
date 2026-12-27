import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

import type { AgentMcpServerSpec } from '../../../../server/agents/agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'

export const GUIDE_MCP_SERVER_NAME = 'agent-center-guide'

export const GUIDE_TOOLS_GUIDANCE =
  'The "agent-center-guide" MCP server answers questions about Agent Center itself (Content Studio and posts, publishing, Personal Assistant jobs and schedules, HQ, the feature workflow, agent-center.config.ts, agent types) from its current source code. Call ask_agent_center with a specific question before you guess what Agent Center can do or say that this project does not mention it. It reads code and can take a minute, so ask one complete question instead of several small ones.'

/**
 * Paths the server needs to find the asking project's model settings and the
 * Agent Center source. They are directories, never credentials.
 */
const FORWARDED_ENV = [
  'AGENT_CENTER_GLOBAL_SETTINGS_ROOT',
  'AGENT_CENTER_SETTINGS_ROOT',
  'AGENT_CENTER_PROJECT_SETTINGS_DIR',
  'AC_ROOT',
  'AC_CLAUDE_COMMAND',
]

function guideServerArgs(props: { home: string; execPath: string }): {
  command: string
  args: string[]
} | null {
  const bundled = join(props.home, 'desktop', '.build', 'guideMcp.cjs')
  if (existsSync(bundled)) return { command: props.execPath, args: [bundled] }
  const tsxCli = join(props.home, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  const source = join(props.home, 'src', 'mcp', 'guideServer.ts')
  if (existsSync(tsxCli) && existsSync(source))
    return { command: props.execPath, args: [tsxCli, source] }
  return null
}

/**
 * Attaches the Agent Center guide to project conversations. Conversations in
 * the Agent Center repository already have its code, so they skip it.
 */
export function resolveGuideCapability(props: {
  root: string
  env?: NodeJS.ProcessEnv
  execPath?: string
}): { server: AgentMcpServerSpec | null; guidance: string | null } {
  const env = props.env ?? process.env
  const home = env.AGENT_CENTER_HOME?.trim()
  if (!home || resolve(home) === resolve(props.root))
    return { server: null, guidance: null }
  if (!existsSync(join(home, 'src'))) return { server: null, guidance: null }
  const launch = guideServerArgs({ home, execPath: props.execPath ?? process.execPath })
  if (!launch) return { server: null, guidance: null }
  const forwarded = Object.fromEntries(
    FORWARDED_ENV.flatMap((name) => {
      const value = env[name]?.trim()
      return value ? [[name, value]] : []
    }),
  )
  return {
    server: {
      name: GUIDE_MCP_SERVER_NAME,
      command: launch.command,
      args: launch.args,
      env: {
        ELECTRON_RUN_AS_NODE: '1',
        ...forwarded,
        AGENT_CENTER_HOME: home,
        AGENT_CENTER_GUIDE_PROJECT_ROOT: props.root,
      },
    },
    guidance: GUIDE_TOOLS_GUIDANCE,
  }
}
