/*
 * The latest lines of each workspace's preview terminal, so the preview panel
 * can show what the dev server prints while it starts. Lines come from the
 * rendered terminal buffer, so prompts, cursor moves, and progress rewrites
 * read as they do in the terminal tab.
 */
const outputs = new Map<string, string[]>()
const listeners = new Set<() => void>()
let snapshot: Record<string, string[]> = {}
let timer: ReturnType<typeof setTimeout> | undefined

function publish(): void {
  timer = undefined
  snapshot = Object.fromEntries(outputs)
  listeners.forEach((listener) => listener())
}

function schedulePublish(): void {
  // Dev servers print in bursts; one render per burst is enough.
  if (!timer) timer = setTimeout(publish, 100)
}

export function subscribePreviewTerminalOutput(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getPreviewTerminalOutputSnapshot(): Record<string, string[]> {
  return snapshot
}

export function setPreviewTerminalOutput(props: {
  workspaceId: string
  lines: string[]
}): void {
  const current = outputs.get(props.workspaceId)
  if (
    current &&
    current.length === props.lines.length &&
    current.every((line, index) => line === props.lines[index])
  )
    return
  outputs.set(props.workspaceId, props.lines)
  schedulePublish()
}

export function resetPreviewTerminalOutput(props: { workspaceId: string }): void {
  if (!outputs.delete(props.workspaceId)) return
  schedulePublish()
}

/** The last non-blank rendered rows, without trailing padding. */
export function visibleOutputLines(props: { rows: string[]; limit: number }): {
  lines: string[]
} {
  const lines = props.rows
    .map((row) => row.trimEnd())
    .filter((row) => row.trim().length > 0)
  return { lines: lines.slice(-props.limit) }
}
