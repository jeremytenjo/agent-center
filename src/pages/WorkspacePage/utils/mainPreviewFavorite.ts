import {
  normalizeBrowserHistoryEntry,
  type BrowserHistoryEntry,
} from '@agent-center/modules/browser/lib/browserHistory/browserHistory'

export function mainPreviewFavorite(props: {
  url: string
  title: string
  favicon?: string
}): { favorite: BrowserHistoryEntry | null } {
  return {
    favorite: normalizeBrowserHistoryEntry({
      url: props.url,
      title: props.title,
      favicon: props.favicon,
      visitedAt: 0,
    }),
  }
}

export function includeMainPreviewFavorite(props: {
  favorites: BrowserHistoryEntry[]
  main: BrowserHistoryEntry | null
  history?: BrowserHistoryEntry[]
}): { favorites: BrowserHistoryEntry[] } {
  const history = new Map((props.history ?? []).map((entry) => [entry.url, entry]))
  const favorites = props.main
    ? [props.main, ...props.favorites.filter((item) => item.url !== props.main?.url)]
    : props.favorites
  return {
    favorites: favorites.map((entry) => {
      const metadata = history.get(entry.url)
      if (!metadata) return entry
      const hostname = new URL(entry.url).hostname
      return {
        ...entry,
        title:
          metadata.title && metadata.title !== hostname ? metadata.title : entry.title,
        favicon: metadata.favicon ?? entry.favicon,
      }
    }),
  }
}
