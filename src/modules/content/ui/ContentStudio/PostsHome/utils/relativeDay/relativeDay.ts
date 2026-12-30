/** "Today" or "Tomorrow" when `at` falls on that local calendar day, otherwise undefined. */
export function relativeDay(props: {
  at: Date
  now?: Date
}): 'Today' | 'Tomorrow' | undefined {
  const now = props.now ?? new Date()
  const startOfDay = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const days = Math.round((startOfDay(props.at) - startOfDay(now)) / 86_400_000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  return undefined
}
