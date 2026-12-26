/** Builds a Google search URL for a command bar web-search query. */
export function buildWebSearchUrl(props: { query: string }): { url: string | null } {
  const query = props.query.trim()
  if (!query) return { url: null }
  const url = new URL('https://www.google.com/search')
  url.searchParams.set('q', query)
  return { url: url.href }
}
