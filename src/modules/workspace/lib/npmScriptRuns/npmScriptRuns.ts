export type NpmScriptRun = {
  script: string
  panelId: string
  startedAt: number
  workspaceId: string
}

const runs = new Map<string, NpmScriptRun>()
const listeners = new Set<() => void>()
let snapshot: NpmScriptRun[] = []

function publish(): void {
  snapshot = [...runs.values()]
  listeners.forEach((listener) => listener())
}

export function subscribeNpmScriptRuns(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getNpmScriptRunsSnapshot(): NpmScriptRun[] {
  return snapshot
}

export function workspaceHasNpmScriptRun(workspaceId: string): boolean {
  return getNpmScriptRunsSnapshot().some((run) => run.workspaceId === workspaceId)
}

export function getNpmScriptRun(
  script: string,
  workspaceId: string,
): NpmScriptRun | undefined {
  for (const run of runs.values()) {
    if (run.script === script && run.workspaceId === workspaceId) return run
  }
  return undefined
}

export function startNpmScriptRun(run: NpmScriptRun): void {
  const key = `${run.workspaceId}:${run.panelId}`
  if (runs.has(key)) return
  runs.set(key, run)
  publish()
}

export function stopNpmScriptRun(panelId: string, workspaceId: string): void {
  if (runs.delete(`${workspaceId}:${panelId}`)) publish()
}

export function clearNpmScriptRuns(): void {
  if (runs.size === 0) return
  runs.clear()
  publish()
}
