export function rankFileSearch(props: { files: string[]; query: string }) {
  const query = props.query.trim().toLowerCase()
  const normalizedQuery = query.replace(/[^\p{L}\p{N}]/gu, '')
  return {
    files: props.files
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
      .slice(0, 50)
      .map((entry) => entry.path),
  }
}
