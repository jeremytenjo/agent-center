/** "Tomorrow at 9:00", "Fri at 16:00" or "Today at 21:00". */
export function formatNextRun(props: { at: string; now?: Date }): { text: string } {
  const at = new Date(props.at)
  const now = props.now ?? new Date()
  const time = at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  const startOfDay = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const days = Math.round((startOfDay(at) - startOfDay(now)) / 86_400_000)
  if (days === 0) return { text: `Today at ${time}` }
  if (days === 1) return { text: `Tomorrow at ${time}` }
  if (days > 1 && days < 7)
    return {
      text: `${at.toLocaleDateString(undefined, { weekday: 'short' })} at ${time}`,
    }
  return {
    text: `${at.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} at ${time}`,
  }
}
