type PreviewTerminalRun = {
  workspaceId: string
  title: string
  command: string
  script: string
  /** Another script whose terminal stops too: the one this run replaces. */
  replaceScript?: string
}
const pending = new Map<string, PreviewTerminalRun>()
const listeners = new Set<() => void>()

export function requestPreviewTerminalRun(props: PreviewTerminalRun): void {
  pending.set(props.workspaceId, props)
  listeners.forEach((listener) => listener())
}
export function takePreviewTerminalRun(props: { workspaceId: string }): {
  request: PreviewTerminalRun | null
} {
  const request = pending.get(props.workspaceId) ?? null
  pending.delete(props.workspaceId)
  return { request }
}
export function subscribePreviewTerminalRun(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
