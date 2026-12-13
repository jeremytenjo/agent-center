/**
 * Agent Center's own local credentials, which an agent runtime's environment
 * must not carry: every shell command an agent runs inherits that
 * environment. The browser MCP server receives its bridge token through its
 * own server environment (resolveAgentCapabilities), not the runtime's, and
 * the host token is read from a pipe and never inherited (readHostToken).
 */
export const agentHiddenEnvKeys = [
  'AGENT_CENTER_BROWSER_CONTROL_TOKEN',
  'AGENT_CENTER_PUBLISHING_HOST_TOKEN',
  'AGENT_CENTER_HOST_TOKEN_FD',
] as const

/** Removes Agent Center's local credentials from an environment, in place. */
export function hideAgentCredentials(props: { env: NodeJS.ProcessEnv }): {
  env: NodeJS.ProcessEnv
} {
  agentHiddenEnvKeys.forEach((key) => delete props.env[key])
  return { env: props.env }
}
