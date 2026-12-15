export type CodexSandboxMode = 'read-only' | 'danger-full-access'

/**
 * The Codex sandbox an Agent Center agent thread runs in. Agents get full file
 * system access, matching the Claude runtime's skipped permissions; without an
 * explicit mode Codex falls back to its read-only default. A feature agent whose
 * worktree was pruned stays read-only at the repository root.
 */
export function codexSandboxMode(props: { readOnly?: boolean } = {}): {
  sandbox: CodexSandboxMode
} {
  return { sandbox: props.readOnly ? 'read-only' : 'danger-full-access' }
}
