import {
  recordBrowserHistory,
  safeFavicon,
} from '../../../../modules/browser/lib/browserHistory/browserHistory'
import {
  getBrowserFavoritesSnapshot,
  setBrowserFavorite,
  subscribeBrowserFavorites,
} from '../../../../modules/browser/lib/browserFavorites/browserFavorites'
import { useEffect, useSyncExternalStore } from 'react'

/** Whether the page is a favorite; also records the visit and refreshes a favorite's title and icon. */
export function usePageFavorite(props: {
  url: string
  mainFavoriteUrl?: string
  pageTitle: string
  pageFavicon: string
  setError: (error: string) => void
}) {
  const { url, pageTitle, pageFavicon, setError } = props
  const favorites = useSyncExternalStore(
    subscribeBrowserFavorites,
    getBrowserFavoritesSnapshot,
    getBrowserFavoritesSnapshot,
  )
  const mainFavorite = url === props.mainFavoriteUrl
  const favorite = mainFavorite || favorites.some((entry) => entry.url === url)
  const canFavorite = /^https?:\/\//i.test(url)

  const updateFavorite = (value: boolean): void => {
    if (!canFavorite || mainFavorite) return
    void setBrowserFavorite({
      entry: {
        url: url,
        title: pageTitle,
        favicon: pageFavicon,
        visitedAt: Date.now(),
      },
      favorite: value,
    }).catch((failure: unknown) =>
      setError(failure instanceof Error ? failure.message : String(failure)),
    )
  }

  useEffect(() => {
    if (!/^https?:/i.test(url)) return
    recordBrowserHistory({
      url: url,
      title: pageTitle || undefined,
      favicon: pageFavicon || undefined,
    })
  }, [url, pageTitle, pageFavicon])

  useEffect(() => {
    if (mainFavorite || (!pageTitle && !pageFavicon)) return
    const existing = favorites.find((entry) => entry.url === url)
    if (!existing) return
    const hostname = new URL(existing.url).hostname
    const currentTitle = pageTitle.trim().slice(0, 500)
    const title =
      currentTitle && currentTitle !== hostname ? currentTitle : existing.title
    const favicon = safeFavicon(pageFavicon) ?? existing.favicon
    if (title === existing.title && favicon === existing.favicon) return
    void setBrowserFavorite({
      entry: { ...existing, title, favicon },
      favorite: true,
    }).catch(() => undefined)
  }, [url, pageTitle, pageFavicon, favorites, mainFavorite])
  return { mainFavorite, favorite, canFavorite, updateFavorite }
}
