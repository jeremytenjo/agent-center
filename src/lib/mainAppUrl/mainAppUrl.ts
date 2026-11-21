/** Expo web dev server that runs the main app; VITE_APP_URL points at another origin. */
const defaultMainAppUrl = 'http://127.0.0.1:8081'

/**
 * Where the "Open App" header link goes. Agent Center runs beside the app it
 * drives, so the link needs the app's origin, not its own.
 */
export function resolveMainAppUrl(props: { configured?: string | null }): {
  url: string
} {
  const configured = (props.configured ?? '').trim()
  const url = configured || defaultMainAppUrl
  return { url: url.replace(/\/+$/, '') }
}

export type MainAppUrl = ReturnType<typeof resolveMainAppUrl>
