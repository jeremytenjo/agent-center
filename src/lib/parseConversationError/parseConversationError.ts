export type ConversationError = {
  message: string
  status?: string
  type?: string
  code?: string
  details: string
}

function stringValue(value: unknown): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return undefined
}

/**
 * Turns a provider error payload into the sentence a person needs. The raw
 * response stays available as pretty-printed details for debugging.
 */
export function parseConversationError(props: {
  text: string
}): ConversationError | null {
  const text = props.text.trim()
  if (!text.startsWith('{') || !text.endsWith('}')) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const record = parsed as Record<string, unknown>
  const errorRecord =
    record.error && typeof record.error === 'object' && !Array.isArray(record.error)
      ? (record.error as Record<string, unknown>)
      : undefined
  const message =
    stringValue(errorRecord?.message) ??
    stringValue(record.message) ??
    stringValue(record.error)
  if (!message) return null
  const status = stringValue(record.status) ?? stringValue(errorRecord?.status)
  const type = stringValue(errorRecord?.type) ?? stringValue(record.type)
  const code = stringValue(errorRecord?.code) ?? stringValue(record.code)
  return {
    message,
    ...(status ? { status } : {}),
    ...(type ? { type } : {}),
    ...(code ? { code } : {}),
    details: JSON.stringify(parsed, null, 2).slice(0, 20_000),
  }
}
