const MAX_DESCRIPTION_LENGTH = 200
const MAX_TITLE_LENGTH = 72

/**
 * Derives the one-line description shown in the feature list from the planning
 * brief. Keep this shared by the create dialog and the server so the preview is
 * exactly what gets stored.
 */
export function oneLineDescription(props: { title: string; brief?: string }): string {
  const title = props.title.trim() || 'this feature'
  const brief = props.brief?.replace(/\r/g, '').trim()
  if (!brief) return `Draft plan for ${title}.`

  const normalized = brief
    .replace(/^[\s>*#-]+/, '')
    .replace(/\s+/g, ' ')
    .trim()
  const sentence = /^(.+?[.!?])(?:\s|$)/.exec(normalized)?.[1] ?? normalized
  return sentence.length > MAX_DESCRIPTION_LENGTH
    ? `${sentence.slice(0, MAX_DESCRIPTION_LENGTH - 1).trimEnd()}…`
    : sentence
}

/**
 * A provisional name used until the planning agent names the feature from the
 * finished plan. It is intentionally a plain phrase from the brief, not a title
 * the human has to write or approve.
 */
export function provisionalTitle(props: { brief?: string }): string {
  const brief = props.brief?.replace(/\s+/g, ' ').trim()
  if (!brief) return 'Untitled feature'
  const sentence = (/^(.+?[.!?])(?:\s|$)/.exec(brief)?.[1] ?? brief)
    .replace(/[.!?]+$/, '')
    .trim()
  if (!sentence) return 'Untitled feature'

  const words = sentence.split(' ')
  let title = ''
  for (const word of words) {
    const candidate = `${title} ${word}`.trim()
    if (candidate.length > MAX_TITLE_LENGTH) break
    title = candidate
  }
  if (!title) title = sentence.slice(0, MAX_TITLE_LENGTH).trim()
  return title.charAt(0).toUpperCase() + title.slice(1)
}
