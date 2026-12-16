/** A page in a project's Browser history or favorites. */
export type BrowserHistoryEntry = {
  url: string
  title: string
  favicon?: string
  visitedAt: number
}

/** A stored entry, or null when it is malformed or not a plain web page. */
export function normalizeBrowserHistoryEntry(value: unknown): BrowserHistoryEntry | null {
  if (!value || typeof value !== 'object') return null
  const entry = value as Record<string, unknown>
  if (typeof entry.url !== 'string' || typeof entry.title !== 'string') return null
  let url: URL
  try {
    url = new URL(entry.url)
  } catch {
    return null
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    return null
  let favicon: string | undefined
  if (typeof entry.favicon === 'string' && entry.favicon.length <= 262144) {
    try {
      const parsed = new URL(entry.favicon)
      if (
        (['http:', 'https:'].includes(parsed.protocol) && entry.favicon.length <= 2000) ||
        (parsed.protocol === 'data:' &&
          (entry.favicon.length <= 2000 ||
            /^data:image\/(?:png|gif|jpeg|webp);base64,/i.test(entry.favicon)))
      )
        favicon = entry.favicon
    } catch {
      /* Ignore malformed favicons. */
    }
  }
  const visitedAt = Number(entry.visitedAt)
  return {
    url: url.href,
    title: entry.title.trim().slice(0, 500) || url.hostname,
    ...(favicon ? { favicon } : {}),
    visitedAt: Number.isFinite(visitedAt) ? visitedAt : Date.now(),
  }
}

/** Newest first, one entry per URL, keeping the best title and favicon. */
export function mergeBrowserHistory(
  current: BrowserHistoryEntry[],
  incoming: BrowserHistoryEntry[],
): BrowserHistoryEntry[] {
  const merged = new Map<string, BrowserHistoryEntry>()
  for (const entry of [...current, ...incoming]) {
    const existing = merged.get(entry.url)
    if (!existing) {
      merged.set(entry.url, entry)
      continue
    }
    const hostname = new URL(entry.url).hostname
    const title =
      entry.title && entry.title !== hostname
        ? entry.title
        : existing.title || entry.title
    if (entry.visitedAt >= existing.visitedAt) {
      merged.set(entry.url, {
        ...existing,
        ...entry,
        title,
        favicon: entry.favicon ?? existing.favicon,
      })
    } else {
      merged.set(entry.url, { ...existing, title })
    }
  }
  return [...merged.values()]
    .sort((left, right) => right.visitedAt - left.visitedAt)
    .slice(0, 150)
}
