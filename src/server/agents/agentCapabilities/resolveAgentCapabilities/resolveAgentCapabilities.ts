import { existsSync } from 'node:fs'
import { join } from 'node:path'

export type AgentMcpServerSpec = {
  name: string
  command: string
  args: string[]
  env: Record<string, string>
}

export type AgentCapabilities = {
  mcpServers: AgentMcpServerSpec[]
  promptAddenda: string[]
}

export const BROWSER_PANEL_PROMPT_NOTE =
  'You have access to the "agent-center-browser" MCP server, which controls the embedded Browser panel in Agent Center. When you need to view, test, or interact with a web page or the running dev server, use it instead of opening an external browser. Open your own tab with browser_open_tab rather than taking over a tab the user is working in; other agents cannot see your tabs. Read a page with browser_snapshot (an accessibility outline with element refs such as e42) and act with browser_click, browser_type, browser_fill_form, browser_select_option, browser_hover, and browser_press_key using those refs; use browser_find on long pages. Check browser_console_messages and browser_network_requests when a page misbehaves, browser_screenshot for visuals, and browser_handle_dialog when a dialog blocks the page. If a call returns "skipped", the user changed that tab: take a new snapshot before acting again.'

function resolveBrowserPanelServer(props: {
  env: NodeJS.ProcessEnv
  home: string
  execPath: string
  browserAgentId?: string
}): { server: AgentMcpServerSpec | null } {
  const bridgeUrl = props.env.AGENT_CENTER_BROWSER_CONTROL_URL?.trim()
  const bridgeToken = props.env.AGENT_CENTER_BROWSER_CONTROL_TOKEN?.trim()
  if (!bridgeUrl || !bridgeToken) return { server: null }

  const baseEnv: Record<string, string> = {
    ELECTRON_RUN_AS_NODE: '1',
    AGENT_CENTER_BROWSER_CONTROL_URL: bridgeUrl,
    AGENT_CENTER_BROWSER_CONTROL_TOKEN: bridgeToken,
    ...(props.browserAgentId
      ? { AGENT_CENTER_BROWSER_AGENT_ID: props.browserAgentId }
      : {}),
  }

  const bundled = join(props.home, 'desktop', '.build', 'browserMcp.cjs')
  if (existsSync(bundled)) {
    return {
      server: {
        name: 'agent-center-browser',
        command: props.execPath,
        args: [bundled],
        env: baseEnv,
      },
    }
  }

  const tsxCli = join(props.home, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  const sourceEntry = join(props.home, 'src', 'mcp', 'browserServer.ts')
  if (existsSync(tsxCli) && existsSync(sourceEntry)) {
    return {
      server: {
        name: 'agent-center-browser',
        command: props.execPath,
        args: [tsxCli, sourceEntry],
        env: baseEnv,
      },
    }
  }

  return { server: null }
}

/**
 * Single runtime-agnostic registry of Agent Center capabilities (MCP servers
 * and prompt instructions) available to every spawned agent runtime.
 */
export function resolveAgentCapabilities(props: {
  env?: NodeJS.ProcessEnv
  home?: string
  execPath?: string
  /** Scopes Browser panel tabs to this agent, e.g. `feature:<id>:agent:<id>` or `conversation:<id>`. */
  browserAgentId?: string
}): { capabilities: AgentCapabilities } {
  const env = props.env ?? process.env
  const home = props.home ?? env.AGENT_CENTER_HOME ?? process.cwd()
  const execPath = props.execPath ?? process.execPath

  const mcpServers: AgentMcpServerSpec[] = []
  const promptAddenda: string[] = []

  const browser = resolveBrowserPanelServer({
    env,
    home,
    execPath,
    ...(props.browserAgentId ? { browserAgentId: props.browserAgentId } : {}),
  })
  if (browser.server) {
    mcpServers.push(browser.server)
    promptAddenda.push(BROWSER_PANEL_PROMPT_NOTE)
  }

  return {
    capabilities: {
      mcpServers,
      promptAddenda,
    },
  }
}

export function appendCapabilityPrompts(props: {
  basePrompt: string
  capabilities: AgentCapabilities
}): { prompt: string } {
  const addenda = props.capabilities.promptAddenda
    .map((entry) => entry.trim())
    .filter(Boolean)
  if (!addenda.length) return { prompt: props.basePrompt }
  return {
    prompt: [props.basePrompt, ...addenda].filter(Boolean).join('\n\n'),
  }
}
