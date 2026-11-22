export type NpmScriptRun = {
  script: string
  panelId: string
  startedAt: number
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

export function getNpmScriptRun(script: string): NpmScriptRun | undefined {
  for (const run of runs.values()) {
    if (run.script === script) return run
  }
  return undefined
}

export function startNpmScriptRun(run: NpmScriptRun): void {
  if (runs.has(run.panelId)) return
  runs.set(run.panelId, run)
  publish()
}

export function stopNpmScriptRun(panelId: string): void {
  if (runs.delete(panelId)) publish()
}

export function clearNpmScriptRuns(): void {
  if (runs.size === 0) return
  runs.clear()
  publish()
}
