/**
 * The feature briefing as a note at the front of a user message. The briefing
 * changes whenever drafts, questions, approvals, or the plan change, so it
 * must not live in the system prompt: a changed system prompt makes the
 * provider read the whole conversation again uncached, and Claude Code keeps
 * the first turn's appended system prompt when it resumes a session, so a
 * briefing there goes stale. The note is sent on a session's first message and
 * again only when the briefing changed since the last one.
 */
export function buildBriefingNote(props: { briefing: string; lastSent?: string }): {
  note: string
} {
  const briefing = props.briefing.trim()
  if (!briefing || briefing === props.lastSent?.trim()) return { note: '' }
  const intro =
    props.lastSent === undefined
      ? 'Current feature briefing from Agent Center (also in the file at $AC_BRIEFING).'
      : 'The feature changed since your last message. This briefing replaces the earlier one.'
  return { note: `<feature-briefing>\n${intro}\n\n${briefing}\n</feature-briefing>` }
}
