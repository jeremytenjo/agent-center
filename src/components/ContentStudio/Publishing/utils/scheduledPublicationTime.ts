export function scheduledPublicationTime(props: { local: string; timeZone: string }) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(props.local))
    throw new Error('Select a publication date and time.')
  const wall = Date.parse(props.local + ':00.000Z')
  if (!Number.isFinite(wall)) throw new Error('Enter a valid publication time.')
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: props.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const matches = Array.from(
    { length: 109 },
    (_, index) => wall + (index - 56) * 15 * 60_000,
  ).filter((candidate) => {
    const parts = Object.fromEntries(
      formatter.formatToParts(candidate).map((part) => [part.type, part.value]),
    )
    return (
      `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}` ===
      props.local
    )
  })
  if (matches.length !== 1)
    throw new Error(
      matches.length
        ? 'This local time occurs twice during a clock change. Select a different time.'
        : 'This local time does not exist in the selected time zone. Select a different time.',
    )
  return {
    scheduledAt: new Date(matches[0]).toISOString(),
    timeZone: formatter.resolvedOptions().timeZone,
  }
}
