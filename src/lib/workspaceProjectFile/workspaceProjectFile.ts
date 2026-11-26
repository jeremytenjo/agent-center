export const WORKSPACE_PROJECT_FILE_CHANGED = 'workspace-project-file-changed'

/** Shared SWR subscription key; one listener for every open editor. */
export const PROJECT_FILE_CHANGES_KEY = 'workspace:project-file-changes'

export function projectFileSwrKey(relativePath: string): string {
  return `/api/project/file?path=${encodeURIComponent(relativePath)}`
}

export function subscribeProjectFileChanges(
  _key: typeof PROJECT_FILE_CHANGES_KEY,
  { next }: { next: (error?: Error | null, data?: string) => void },
): () => void {
  const onChange = (event: Event) => {
    const path = (event as CustomEvent<{ path?: string }>).detail?.path
    if (typeof path === 'string') next(null, path)
  }
  window.addEventListener(WORKSPACE_PROJECT_FILE_CHANGED, onChange)
  window.addEventListener('workspace-config-file-changed', onChange)
  return () => {
    window.removeEventListener(WORKSPACE_PROJECT_FILE_CHANGED, onChange)
    window.removeEventListener('workspace-config-file-changed', onChange)
  }
}

export function sameProjectRelativePath(left: string, right: string): boolean {
  const normalize = (value: string) =>
    value.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '')
  const a = normalize(left)
  const b = normalize(right)
  if (!a || !b) return false
  if (a === b) return true
  if (a.endsWith(`/${b}`) || b.endsWith(`/${a}`)) return true
  const configName = 'agent-center.config.ts'
  return a.endsWith(configName) && b.endsWith(configName)
}

export function dispatchWorkspaceProjectFileChanged(path: string): void {
  window.dispatchEvent(
    new CustomEvent(WORKSPACE_PROJECT_FILE_CHANGED, { detail: { path } }),
  )
  window.dispatchEvent(
    new CustomEvent('workspace-config-file-changed', { detail: { path } }),
  )
}