/**
 * MCP servers ask the person to confirm something (Roblox Studio before it
 * changes permissions, a server that needs a sign-in page) with an
 * elicitation. Codex forwards one as this app-server request, and Agent Center
 * shows it as an approval in the chat instead of refusing it.
 */
export const MCP_ELICITATION_METHOD = 'mcpServer/elicitation/request'

/** The app-server requests Agent Center answers with the person's decision. */
export function isPersonRequest(props: { method: string }): boolean {
  return (
    props.method.endsWith('/requestApproval') || props.method === MCP_ELICITATION_METHOD
  )
}

type FieldSchema = {
  type?: string
  default?: unknown
  enum?: unknown[]
  oneOf?: { const?: unknown }[]
  items?: { enum?: unknown[]; anyOf?: { const?: unknown }[] }
}

/**
 * The form an accepted elicitation sends. The chat offers Accept and Decline,
 * so each field takes its default; a yes-or-no field without one is a
 * confirmation and accepting means yes, and a choice takes its first option.
 * Free-text fields without a default stay empty.
 */
export function elicitationAcceptContent(props: {
  requestedSchema: unknown
}): Record<string, unknown> {
  const schema = props.requestedSchema as { properties?: Record<string, FieldSchema> }
  const properties = schema && typeof schema === 'object' ? (schema.properties ?? {}) : {}
  const content: Record<string, unknown> = {}
  for (const [name, field] of Object.entries(properties)) {
    if (!field || typeof field !== 'object') continue
    if (field.default !== undefined && field.default !== null) {
      content[name] = field.default
      continue
    }
    if (field.type === 'boolean') content[name] = true
    else if (field.enum?.length) content[name] = field.enum[0]
    else if (field.oneOf?.[0]?.const !== undefined) content[name] = field.oneOf[0].const
  }
  return content
}

/** The app-server's answer to an elicitation the person accepted or declined. */
export function elicitationResult(props: {
  decision: 'accept' | 'acceptForSession' | 'decline'
  content?: Record<string, unknown>
}): { action: 'accept' | 'decline'; content: Record<string, unknown> | null } {
  return props.decision === 'decline'
    ? { action: 'decline', content: null }
    : { action: 'accept', content: props.content ?? {} }
}
