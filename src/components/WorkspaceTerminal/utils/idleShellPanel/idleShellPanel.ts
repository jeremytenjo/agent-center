/**
 * The first terminal tab a dev command can take over: a plain shell (not a
 * script, command, or preview tab) with nothing running in it. null when every
 * shell is busy, so the dev command opens a tab of its own.
 */
export function idleShellPanel(props: {
  panels: { id: string; params?: Record<string, unknown> }[]
  /** The foreground process each tab reported; null or missing when at its prompt. */
  activities: { panelId: string; title: string | null }[]
}): { panelId: string | null } {
  const busy = new Set(
    props.activities
      .filter((activity) => activity.title !== null)
      .map((activity) => activity.panelId),
  )
  const panel = props.panels.find(
    (candidate) =>
      !candidate.params?.command &&
      !candidate.params?.script &&
      !candidate.params?.preview &&
      !busy.has(candidate.id),
  )
  return { panelId: panel?.id ?? null }
}
