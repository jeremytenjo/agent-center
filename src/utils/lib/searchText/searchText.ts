const escapeRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Finds a word-prefixed, case-insensitive match so "ok" does not match "cookie". */
export function searchMatchIndex(text: string, query: string): number {
  const needle = query.trim()
  if (!needle) return -1
  const match = new RegExp(`(^|[^a-z0-9])${escapeRegExp(needle)}`, 'i').exec(text)
  if (!match) return -1
  return match.index + match[1].length
}

export function matchesSearchQuery(text: string, query: string): boolean {
  return searchMatchIndex(text, query) >= 0
}
