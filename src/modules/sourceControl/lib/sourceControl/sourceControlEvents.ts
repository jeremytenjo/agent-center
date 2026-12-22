export const SOURCE_CONTROL_CHANGED = 'source-control-changed'

/** Shared SWR subscription key for git status and diff refresh. */
export const SOURCE_CONTROL_CHANGES_KEY = 'workspace:source-control-changes'

let sourceControlRevision = 0

export function subscribeSourceControlChanges(
  _key: typeof SOURCE_CONTROL_CHANGES_KEY,
  { next }: { next: (error?: Error | null, data?: number) => void },
): () => void {
  const onChange = (event: Event) => {
    const revision =
      (event as CustomEvent<{ revision?: number }>).detail?.revision ?? Date.now()
    next(null, revision)
  }
  window.addEventListener(SOURCE_CONTROL_CHANGED, onChange)
  return () => window.removeEventListener(SOURCE_CONTROL_CHANGED, onChange)
}

export function dispatchSourceControlChanged(): void {
  sourceControlRevision += 1
  window.dispatchEvent(
    new CustomEvent(SOURCE_CONTROL_CHANGED, {
      detail: { revision: sourceControlRevision },
    }),
  )
}
