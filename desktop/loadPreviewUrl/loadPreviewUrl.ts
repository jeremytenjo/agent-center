import type { WebContentsView } from 'electron'

/**
 * Loads a URL in a preview. `loadURL` rejects with ERR_ABORTED (-3) when the
 * page replaces its own navigation, as a redirect or a client-side URL rewrite
 * does (Google search adds `sei=`). The page still loads, so that is not a
 * failure; every other load error still rejects.
 */
export async function loadPreviewUrl(view: WebContentsView, url: string): Promise<void> {
  try {
    await view.webContents.loadURL(url)
  } catch (error) {
    if (isAbortedLoad(error)) return
    throw error
  }
}

export function isAbortedLoad(error: unknown): boolean {
  const failure = error as { errno?: unknown; code?: unknown } | null
  return failure?.errno === -3 || failure?.code === 'ERR_ABORTED'
}

/** Navigates a preview to an address typed or chosen in its toolbar. */
export async function navigatePreviewUrl(
  view: WebContentsView,
  address: string,
): Promise<void> {
  const url = new URL(address)
  if (!['http:', 'https:'].includes(url.protocol))
    throw new Error('Preview must use an HTTP or HTTPS URL')
  await loadPreviewUrl(view, url.href)
}
