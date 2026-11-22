export function rankFileSearch(props: { files: string[]; query: string }) {
  const query = props.query.trim().toLowerCase()
  return {
    files: props.files
      .map((path) => {
        const lower = path.toLowerCase()
        const basename = lower.slice(lower.lastIndexOf('/') + 1)
        if (!query) return { path, score: 0 }
        if (basename.startsWith(query)) return { path, score: 0 }
        if (basename.includes(query)) return { path, score: 1 }
        if (lower.includes(query)) return { path, score: 2 }
        let index = 0
        for (const char of lower) if (char === query[index]) index++
        return { path, score: index === query.length ? 3 : 4 }
      })
      .filter((entry) => entry.score < 4)
      .sort(
        (left, right) => left.score - right.score || left.path.localeCompare(right.path),
      )
      .slice(0, 50)
      .map((entry) => entry.path),
  }
}
