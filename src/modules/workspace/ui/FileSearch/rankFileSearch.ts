/** A file's type for filtering: its lowercased extension, or '' when it has none. */
export function fileType(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  // A dotfile such as `.gitignore` has no extension.
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/**
 * Ranks the files matching the query, best first, keeping the first 50 of the
 * chosen `type` (every type when left out). `types` counts each extension
 * across every match, before the type filter, most common first.
 */
export function rankFileSearch(props: { files: string[]; query: string; type?: string }) {
  const query = props.query.trim().toLowerCase()
  const normalizedQuery = query.replace(/[^\p{L}\p{N}]/gu, '')
  const matches = props.files
    .map((path) => {
      const lower = path.toLowerCase()
      const basename = lower.slice(lower.lastIndexOf('/') + 1)
      if (!query) return { path, score: 0 }
      if (basename.startsWith(query)) return { path, score: 0 }
      if (basename.includes(query)) return { path, score: 1 }
      const normalizedBasename = basename.replace(/[^\p{L}\p{N}]/gu, '')
      if (normalizedQuery && normalizedBasename.startsWith(normalizedQuery))
        return { path, score: 2 }
      if (normalizedQuery && normalizedBasename.includes(normalizedQuery))
        return { path, score: 3 }
      if (lower.includes(query)) return { path, score: 4 }
      let index = 0
      for (const char of basename) if (char === query[index]) index++
      if (index === query.length) return { path, score: 5 }
      index = 0
      for (const char of lower) if (char === query[index]) index++
      return { path, score: index === query.length ? 6 : 7 }
    })
    .filter((entry) => entry.score < 7)
    .sort(
      (left, right) => left.score - right.score || left.path.localeCompare(right.path),
    )
    .map((entry) => entry.path)
  const counts = new Map<string, number>()
  for (const path of matches) {
    const type = fileType(path)
    if (type) counts.set(type, (counts.get(type) ?? 0) + 1)
  }
  return {
    files: (props.type
      ? matches.filter((path) => fileType(path) === props.type)
      : matches
    ).slice(0, 50),
    types: [...counts]
      .map(([type, count]) => ({ type, count }))
      .sort(
        (left, right) => right.count - left.count || left.type.localeCompare(right.type),
      ),
  }
}
