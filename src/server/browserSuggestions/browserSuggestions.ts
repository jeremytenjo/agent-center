import { isSearchSuggestionQuery } from '../../modules/browser/core/addressSuggestions/addressSuggestions'

export async function getBrowserSuggestions(props: {
  query: string
}): Promise<{ suggestions: string[] }> {
  const query = props.query.trim()
  if (!isSearchSuggestionQuery({ value: query }).eligible) return { suggestions: [] }
  const url = new URL('https://suggestqueries.google.com/complete/search')
  url.searchParams.set('client', 'firefox')
  url.searchParams.set('q', query)
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2500) })
    if (!response.ok) return { suggestions: [] }
    const payload: unknown = await response.json()
    if (!Array.isArray(payload) || payload[0] !== query || !Array.isArray(payload[1]))
      return { suggestions: [] }
    return {
      suggestions: [
        ...new Set<string>(
          payload[1].filter(
            (value: unknown): value is string =>
              typeof value === 'string' && value.trim().length > 0 && value.length <= 200,
          ),
        ),
      ].slice(0, 6),
    }
  } catch {
    return { suggestions: [] }
  }
}
