import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** The Codex CLI used by status, login, and agent runs. */
export function resolveCodexCommand(props: { override?: string | null } = {}): string {
  if (props.override) return props.override
  if (process.env.FM_CODEX_COMMAND) return process.env.FM_CODEX_COMMAND
  if (process.platform === 'darwin') {
    for (const codexHome of new Set([
      process.env.CODEX_HOME,
      join(homedir(), '.codex'),
    ])) {
      if (!codexHome) continue
      const bundled = join(
        codexHome,
        'plugins',
        '.plugin-appserver',
        'codex-cli',
        'CodexCLI.app',
        'Contents',
        'MacOS',
        'codex',
      )
      if (existsSync(bundled)) return bundled
    }
  }
  return 'codex'
}
