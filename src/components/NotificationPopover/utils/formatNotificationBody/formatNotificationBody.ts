export function formatNotificationBody(props: { body: string }): { body: string } {
  const start = props.body.search(/[\[{]/)
  if (start < 0) return { body: props.body }

  try {
    const parsed: unknown = JSON.parse(props.body.slice(start))
    const prefix = props.body.slice(0, start)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const record = parsed as Record<string, unknown>
      const error = record.error
      if (error && typeof error === 'object' && !Array.isArray(error)) {
        const message = (error as Record<string, unknown>).message
        if (typeof message === 'string' && message.trim()) {
          return { body: `${prefix}${message}` }
        }
      }
      if (typeof record.message === 'string' && record.message.trim()) {
        return { body: `${prefix}${record.message}` }
      }
    }
    return { body: `${prefix}${JSON.stringify(parsed, null, 2)}` }
  } catch {
    return { body: props.body }
  }
}
