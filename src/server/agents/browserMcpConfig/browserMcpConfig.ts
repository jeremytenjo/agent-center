import { existsSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export type BrowserMcpSpec = {
  name: string
  command: string
  args: string[]
  env: Record<string, string>
}

export const BROWSER_PANEL_PROMPT_NOTE =
  'You have access to the "agent-center-browser" MCP server (browser_list_tabs, browser_screenshot, browser_snapshot, browser_navigate, browser_click, browser_type, browser_press_key, browser_scroll, browser_eval, browser_wait), which directly controls the embedded Browser panel in Agent Center. When you need to view, test, or interact with a web page or the running dev server, use these tools on the Browser panel instead of opening an external browser.'

export function resolveBrowserMcpSpec(props: {
  env?: NodeJS.ProcessEnv
  home?: string
  execPath?: string
}): { spec: BrowserMcpSpec | null } {
  const sourceEnv = props.env ?? process.env
  const bridgeUrl = sourceEnv.AGENT_CENTER_BROWSER_CONTROL_URL?.trim()
  const bridgeToken = sourceEnv.AGENT_CENTER_BROWSER_CONTROL_TOKEN?.trim()
  if (!bridgeUrl || !bridgeToken) return { spec: null }

  const home = props.home ?? sourceEnv.AGENT_CENTER_HOME ?? process.cwd()
  const bundled = join(home, 'desktop', '.build', 'browserMcp.cjs')
  const execPath = props.execPath ?? process.execPath
  const baseEnv: Record<string, string> = {
    ELECTRON_RUN_AS_NODE: '1',
    AGENT_CENTER_BROWSER_CONTROL_URL: bridgeUrl,
    AGENT_CENTER_BROWSER_CONTROL_TOKEN: bridgeToken,
  }

  if (existsSync(bundled)) {
    return {
      spec: {
        name: 'agent-center-browser',
        command: execPath,
        args: [bundled],
        env: baseEnv,
      },
    }
  }

  const tsxCli = join(home, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  const sourceEntry = join(home, 'src', 'mcp', 'browserServer.ts')
  if (existsSync(tsxCli) && existsSync(sourceEntry)) {
    return {
      spec: {
        name: 'agent-center-browser',
        command: execPath,
        args: [tsxCli, sourceEntry],
        env: baseEnv,
      },
    }
  }

  return { spec: null }
}

export async function writeClaudeBrowserMcpConfig(props: {
  directory: string
  env?: NodeJS.ProcessEnv
  home?: string
  execPath?: string
}): Promise<{ file: string | null }> {
  const { spec } = resolveBrowserMcpSpec({
    ...(props.env ? { env: props.env } : {}),
    ...(props.home ? { home: props.home } : {}),
    ...(props.execPath ? { execPath: props.execPath } : {}),
  })
  if (!spec) return { file: null }
  const file = join(props.directory, 'browser-mcp-config.json')
  await writeFile(
    file,
    JSON.stringify(
      {
        mcpServers: {
          [spec.name]: {
            command: spec.command,
            args: spec.args,
            env: spec.env,
          },
        },
      },
      null,
      2,
    ),
    { mode: 0o600 },
  )
  return { file }
}

function tomlString(props: { value: string }): string {
  return JSON.stringify(props.value)
}

export function codexBrowserMcpArgs(props: {
  env?: NodeJS.ProcessEnv
  home?: string
  execPath?: string
}): { args: string[] } {
  const { spec } = resolveBrowserMcpSpec({
    ...(props.env ? { env: props.env } : {}),
    ...(props.home ? { home: props.home } : {}),
    ...(props.execPath ? { execPath: props.execPath } : {}),
  })
  if (!spec) return { args: [] }
  const key = 'mcp_servers.agent_center_browser'
  const envEntries = Object.entries(spec.env)
    .map(([envKey, envValue]) => `${envKey} = ${tomlString({ value: envValue })}`)
    .join(', ')
  return {
    args: [
      '-c',
      `${key}.command=${tomlString({ value: spec.command })}`,
      '-c',
      `${key}.args=[${spec.args.map((arg) => tomlString({ value: arg })).join(', ')}]`,
      '-c',
      `${key}.env={ ${envEntries} }`,
    ],
  }
}

export function dshBrowserMcpPatchLines(props: {
  env?: NodeJS.ProcessEnv
  home?: string
  execPath?: string
}): { lines: string[] } {
  const { spec } = resolveBrowserMcpSpec({
    ...(props.env ? { env: props.env } : {}),
    ...(props.home ? { home: props.home } : {}),
    ...(props.execPath ? { execPath: props.execPath } : {}),
  })
  if (!spec) return { lines: [] }
  return {
    lines: [
      '    - id: agent-center-browser-mcp',
      '      name: "@deepseek-ai/dsh-mcp-client"',
      '      config:',
      '        transport: "stdio"',
      `        serverName: ${JSON.stringify(spec.name)}`,
      `        command: ${JSON.stringify(spec.command)}`,
      `        args: ${JSON.stringify(spec.args)}`,
      '        env:',
      ...Object.entries(spec.env).map(
        ([envKey, envValue]) => `          ${envKey}: ${JSON.stringify(envValue)}`,
      ),
    ],
  }
}
