import { existsSync } from 'node:fs'
import { join } from 'node:path'

import {
  computerUseExecutable,
  readComputerUseSettings,
} from '../../../../core/agents/computerUse/computerUse'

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
  'The "agent-center-browser" MCP server controls the Browser panel in Agent Center; use it, not an external browser, to view or test pages and the dev server. Start with browser_tabs (action "list"): when one of the user\'s tabs already shows the site you need (often signed in, such as Discord or Gmail), pass its tabId and work there instead of opening a duplicate. Open your own tab with browser_tabs (action "open") only when no open tab fits; other agents cannot see it. Use browser_tabs (action "focus", tabId) to reveal a hidden tab (visible: false) so it has non-zero bounds for clicks. Read pages with browser_snapshot (element refs such as e42, browser_find on long pages) and act with those refs. Upload files with browser_upload_file on the upload button or file input, never through the native file picker. Use browser_logs when a page misbehaves and browser_screenshot for visuals. A "skipped" result means the user changed that tab: snapshot again before acting.'

export const COMPUTER_USE_PROMPT_NOTE =
  'The "agent-center-computer" MCP server operates desktop apps on the user\'s computer in the background, while the user keeps working. Use the agent-center-browser server for web pages instead when it can do the job. Start with list_apps. Look as cheaply as each step allows: find a control with query (text and/or role; no tree, no screenshot, a few hundred tokens) and act on its index. When you need the whole window, call get_app_state with include_screenshot false, or with a lower max_tree_nodes in apps with large trees such as Electron apps; take a screenshot only to check something visual or to act by pixel coordinates, which need a fresh one. Act on indexes from the latest query or get_app_state, and look again after the UI changes. Every step costs a model turn, so take the shortest path: to reach a folder or file in Finder, do not click through folders; press super+shift+g, type the full path (a file path selects the file) and press Return, then look once. Never activate, raise or move the user\'s windows or pointer, and do not use the "global" click method. Browser and Electron apps (Chrome, Slack, VS Code) stop drawing covered windows, and Agent Center usually covers them: before acting in one, call get_app_state with window_placement "agent_display", which moves that window to a private display the user does not see, and use click_method "sky_click" and key_method "sky_key" when default clicks or typing do not land. When you are done with the window, call get_app_state with window_placement "restore", and tell the user it was off their screen meanwhile; Agent Center also restores parked windows after your turn ends. This is the user\'s real session: leave password managers and unrelated private content alone, and ask before sending, deleting, purchasing or approving anything. If a call reports missing Accessibility or Screen Recording access, ask the user to grant it to Agent Center in Settings > Permissions and then reopen Agent Center.'

/**
 * Computer use runs the pinned open-computer-use MCP server. Its app agent
 * proxy is turned off so it acts inside the agent's own process tree and uses
 * the Screen Recording and Accessibility access granted to Agent Center,
 * instead of asking for a second grant for its helper app.
 *
 * Its virtual display is turned on so agents work in the background. Chromium
 * apps hide a covered window's page (no rendering, no web accessibility tree),
 * and Agent Center itself usually covers the browser, so the agent parks the
 * window on a private display with `agent_display`, acts there without taking
 * the user's focus or pointer, and restores it. `computerUseTurns` restores
 * any window still parked when the last agent turn ends.
 */
function resolveComputerUseServer(props: { env: NodeJS.ProcessEnv; home: string }): {
  server: AgentMcpServerSpec | null
} {
  if (props.env.AGENT_CENTER_DESKTOP !== '1') return { server: null }
  if (!readComputerUseSettings().settings.enabled) return { server: null }
  const { executable } = computerUseExecutable({ home: props.home })
  if (!executable) return { server: null }
  return {
    server: {
      name: 'agent-center-computer',
      command: executable,
      args: ['mcp'],
      env: {
        OPEN_COMPUTER_USE_DISABLE_APP_AGENT_PROXY: '1',
        OPEN_COMPUTER_USE_VIRTUAL_DISPLAY_ENABLED: 'true',
      },
    },
  }
}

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
  /** Conversation-specific servers, such as the handoff tools bound to one conversation. */
  additionalServers?: AgentMcpServerSpec[]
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

  const computer = resolveComputerUseServer({ env, home })
  if (computer.server) {
    mcpServers.push(computer.server)
    promptAddenda.push(COMPUTER_USE_PROMPT_NOTE)
  }

  mcpServers.push(...(props.additionalServers ?? []))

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
