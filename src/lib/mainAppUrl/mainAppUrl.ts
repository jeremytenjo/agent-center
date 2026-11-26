/** Explicit project configuration takes precedence over framework defaults. */
const defaultMainAppUrl = 'http://127.0.0.1:8081'

/**
 * Where the "Open App" header link goes. Agent Center runs beside the app it
 * drives, so the link needs the app's origin, not its own.
 */
export function resolveMainAppUrl(props: {
  configured?: string | null
  dependencies?: Record<string, unknown>
}): {
  url: string
} {
  const configured = (props.configured ?? '').trim()
  const url =
    configured ||
    (props.dependencies?.next
      ? 'http://127.0.0.1:3000'
      : props.dependencies?.expo
        ? defaultMainAppUrl
        : props.dependencies?.vite
          ? 'http://127.0.0.1:5173'
          : defaultMainAppUrl)
  return { url: url.replace(/\/+$/, '') }
}

export type MainAppUrl = ReturnType<typeof resolveMainAppUrl>

/** Overrides the port on a local preview origin while keeping the host and scheme. */
export function applyPreviewPort(props: { url: string; port?: number | null }): string {
  if (props.port === undefined || props.port === null) return props.url
  const next = new URL(props.url)
  next.port = String(props.port)
  return next.origin
}
