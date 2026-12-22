import { fileChangeKindLabel } from '@agent-center/schemas/providerEvent.schema'

export type FileChange = {
  path: string
  kind?: string
  diff?: string
  additions: number
  deletions: number
}

export type FileChangeSummary = {
  files: FileChange[]
  additions: number
  deletions: number
}

/** Count changed lines in a unified diff, ignoring the file headers. */
export const countDiffLines = (
  diff: string | undefined,
): { additions: number; deletions: number } => {
  let additions = 0
  let deletions = 0
  for (const line of (diff ?? '').split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) continue
    if (line.startsWith('+')) additions += 1
    else if (line.startsWith('-')) deletions += 1
  }
  return { additions, deletions }
}

/**
 * Summarize the file-change items a runtime reported for one stretch of work.
 * A path edited more than once keeps its first position and accumulates counts.
 */
export function summarizeFileChanges(
  items: { changes?: { path: string; kind?: unknown; diff?: string }[] }[],
): FileChangeSummary {
  const files: FileChange[] = []
  const byPath = new Map<string, FileChange>()
  for (const item of items) {
    for (const change of item.changes ?? []) {
      if (!change.path) continue
      const counts = countDiffLines(change.diff)
      // Stored Codex changes may carry `kind` as `{ type, move_path }`.
      const kind = fileChangeKindLabel(change.kind)
      const existing = byPath.get(change.path)
      if (existing) {
        existing.additions += counts.additions
        existing.deletions += counts.deletions
        if (change.diff) existing.diff = change.diff
        if (kind) existing.kind = kind
        continue
      }
      const file: FileChange = {
        path: change.path,
        ...(kind ? { kind } : {}),
        ...(change.diff ? { diff: change.diff } : {}),
        ...counts,
      }
      byPath.set(change.path, file)
      files.push(file)
    }
  }
  return {
    files,
    additions: files.reduce((total, file) => total + file.additions, 0),
    deletions: files.reduce((total, file) => total + file.deletions, 0),
  }
}
