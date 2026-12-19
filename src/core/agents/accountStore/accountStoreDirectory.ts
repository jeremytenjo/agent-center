import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * The folder of a provider account store (`~/.agent-center/<name>` unless the
 * variable names another). A test process (`AGENT_CENTER_TEST=1`) must name its
 * own folder: falling back to the person's real store leaves an account behind
 * for every temporary project, and every listing then checks each of them.
 */
export function accountStoreDirectory(props: {
  variable: 'AGENT_CENTER_CODEX_ACCOUNTS' | 'AGENT_CENTER_CLAUDE_ACCOUNTS'
  name: string
  env?: NodeJS.ProcessEnv
}): string {
  const env = props.env ?? process.env
  const configured = env[props.variable]
  if (configured) return configured
  if (env.AGENT_CENTER_TEST === '1')
    throw new Error(
      `${props.variable} must be set in tests; the real account store in ~/.agent-center/${props.name} is refused.`,
    )
  return join(homedir(), '.agent-center', props.name)
}
