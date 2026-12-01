export const WORKSPACE_PROJECT_FILE_CHANGED = 'workspace-project-file-changed'

/** Shared SWR subscription key; one listener for every open editor. */
export const PROJECT_FILE_CHANGES_KEY = 'workspace:project-file-changes'

export function projectFileSwrKey(relativePath: string): string {
  return `/api/project/file?path=${encodeURIComponent(relativePath)}`
}

/** One batch of changed project files; `seq` differs for every batch. */
export type ProjectFileChanges = { paths: string[]; structural: boolean; seq: number }

let changeSeq = 0

export function subscribeProjectFileChanges(
  _key: typeof PROJECT_FILE_CHANGES_KEY,
  { next }: { next: (error?: Error | null, data?: ProjectFileChanges) => void },
): () => void {
  const onChange = (event: Event) => {
    const detail = (event as CustomEvent<{ paths?: unknown; structural?: unknown }>)
      .detail
    const paths = Array.isArray(detail?.paths)
      ? detail.paths.filter((path): path is string => typeof path === 'string')
      : []
    if (paths.length === 0) return
    changeSeq += 1
    next(null, { paths, structural: detail?.structural === true, seq: changeSeq })
  }
  window.addEventListener(WORKSPACE_PROJECT_FILE_CHANGED, onChange)
  return () => {
    window.removeEventListener(WORKSPACE_PROJECT_FILE_CHANGED, onChange)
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
  dispatchWorkspaceProjectFilesChanged({ paths: [path], structural: false })
}

/** Tells every open editor, file tree, and Source control view which files changed. */
export function dispatchWorkspaceProjectFilesChanged(props: {
  paths: string[]
  structural: boolean
}): void {
  window.dispatchEvent(
    new CustomEvent(WORKSPACE_PROJECT_FILE_CHANGED, {
      detail: { paths: props.paths, structural: props.structural },
    }),
  )
}
