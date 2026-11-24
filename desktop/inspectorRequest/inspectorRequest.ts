export type InspectorRequest = {
  file: string
  line?: number
  column?: number
}

/**
 * Reads the request Code Inspector sends to its dev server when a click should
 * open a file in an editor.
 */
export function readInspectorRequest(props: { url: string }): {
  request: InspectorRequest | null
} {
  let target: URL
  try {
    target = new URL(props.url)
  } catch {
    return { request: null }
  }
  if (target.protocol !== 'http:') return { request: null }
  const file = target.searchParams.get('file')
  if (!file) return { request: null }
  const line = Number(target.searchParams.get('line'))
  const column = Number(target.searchParams.get('column'))
  return {
    request: {
      file,
      ...(Number.isInteger(line) && line > 0 ? { line } : {}),
      ...(Number.isInteger(column) && column > 0 ? { column } : {}),
    },
  }
}
