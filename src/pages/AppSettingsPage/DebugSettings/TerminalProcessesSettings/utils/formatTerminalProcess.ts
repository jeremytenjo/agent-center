/** Relative age for a terminal process timestamp; `now` comes from `useNow`. */
export function formatTerminalProcessAge(props: {
  at: string | null
  now: number
}): string {
  if (!props.at) return '—'
  const time = Date.parse(props.at)
  if (!Number.isFinite(time)) return '—'
  const seconds = Math.max(0, Math.floor((props.now - time) / 1000))
  if (seconds < 45) return 'just now'
  if (seconds < 3600) return `${Math.max(1, Math.floor(seconds / 60))}m ago`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86_400)}d ago`
}
