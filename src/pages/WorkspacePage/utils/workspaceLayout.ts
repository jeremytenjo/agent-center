type StoredWorkspaceLayout = { version: 1; layout: Record<string, unknown> }

export function getPersistablePreviewUrl(props: {
  url: string
  loading: boolean
  project: boolean
}): { url: string | null } {
  if (props.project || props.loading || !props.url) return { url: null }
  if (props.url === 'about:blank') return { url: props.url }
  try {
    const url = new URL(props.url)
    if (['http:', 'https:'].includes(url.protocol)) return { url: url.href }
  } catch {
    // Ignore transient or invalid preview addresses.
  }
  return { url: null }
}

/**
 * Reads a workspace dock snapshot. Older projects stored a raw Dockview layout
 * for the preview workspace, so anything without the version wrapper is
 * ignored and treated as a fresh workspace.
 */
export function readWorkspaceLayout(props: {
  value: unknown
}): { layout: StoredWorkspaceLayout['layout'] } | null {
  if (typeof props.value !== 'object' || props.value === null) return null
  const candidate = props.value as { version?: unknown; layout?: unknown }
  if (
    candidate.version !== 1 ||
    typeof candidate.layout !== 'object' ||
    candidate.layout === null
  )
    return null
  const layout = candidate.layout as { grid?: unknown; panels?: unknown }
  if (typeof layout.grid !== 'object' || layout.grid === null) return null
  if (typeof layout.panels !== 'object' || layout.panels === null) return null
  return { layout: candidate.layout as StoredWorkspaceLayout['layout'] }
}
