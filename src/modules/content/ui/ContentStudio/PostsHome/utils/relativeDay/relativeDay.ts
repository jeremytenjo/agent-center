/**
 * "Today", "Tomorrow" or "In 3 days" by local calendar day, so a scheduled date
 * shows how many days are left. Past days are unlabeled.
 */
export function relativeDay(props: { at: Date; now?: Date }): string | undefined {
  const now = props.now ?? new Date()
  const startOfDay = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const days = Math.round((startOfDay(props.at) - startOfDay(now)) / 86_400_000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days > 1) return `In ${days} days`
  return undefined
}
