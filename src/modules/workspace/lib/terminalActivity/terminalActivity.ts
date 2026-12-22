export type TerminalActivity = {
  workspaceId: string
  panelId: string
  title: string | null
  longRunning: boolean
}

const activities = new Map<string, TerminalActivity>()
const listeners = new Set<() => void>()
let snapshot: TerminalActivity[] = []

function publish(): void {
  snapshot = [...activities.values()]
  listeners.forEach((listener) => listener())
}

export function subscribeTerminalActivity(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getTerminalActivitySnapshot(): TerminalActivity[] {
  return snapshot
}

export function setTerminalActivity(props: TerminalActivity): void {
  const key = `${props.workspaceId}:${props.panelId}`
  const current = activities.get(key)
  if (
    current &&
    current.title === props.title &&
    current.longRunning === props.longRunning
  )
    return
  activities.set(key, props)
  publish()
}

export function clearTerminalActivity(props: {
  workspaceId: string
  panelId: string
}): void {
  if (activities.delete(`${props.workspaceId}:${props.panelId}`)) publish()
}
