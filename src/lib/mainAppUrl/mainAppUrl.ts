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
