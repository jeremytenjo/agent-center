import type { RecordedRequest } from '../createMockAnthropicServer/createMockAnthropicServer'

/** Removes cache breakpoints, which Claude Code moves every turn without changing content. */
function stripCacheControl(props: { value: unknown }): unknown {
  if (Array.isArray(props.value))
    return props.value.map((value) => stripCacheControl({ value }))
  if (!props.value || typeof props.value !== 'object') return props.value
  return Object.fromEntries(
    Object.entries(props.value as Record<string, unknown>)
      .filter(([key]) => key !== 'cache_control')
      .map(([key, value]) => [key, stripCacheControl({ value })]),
  )
}

/** A message whose content is a plain string is the same prompt as one text block holding it. */
function normalizeMessages(props: { messages: unknown }): unknown {
  if (!Array.isArray(props.messages)) return props.messages
  return props.messages.map((message) => {
    if (!message || typeof message !== 'object') return message
    const content = (message as { content?: unknown }).content
    return typeof content === 'string'
      ? { ...(message as object), content: [{ type: 'text', text: content }] }
      : message
  })
}

function same(props: { left: unknown; right: unknown }): boolean {
  return (
    JSON.stringify(stripCacheControl({ value: props.left })) ===
    JSON.stringify(stripCacheControl({ value: props.right }))
  )
}

/** The text of a system prompt, without the per-request billing header Claude Code puts first. */
function systemText(props: { system: unknown }): unknown {
  if (!Array.isArray(props.system)) return props.system
  return props.system.filter(
    (block) =>
      !(
        block &&
        typeof block === 'object' &&
        String((block as { text?: unknown }).text ?? '').startsWith(
          'x-anthropic-billing-header',
        )
      ),
  )
}

export type PrefixReport = {
  requests: number
  /** Requests whose system prompt differs from the request before. */
  systemChanged: number
  /** Requests whose tool list differs from the request before. */
  toolsChanged: number
  /** Requests whose messages do not start with all of the previous request's messages. */
  historyRewritten: number
  /** Requests that can reuse the previous request's cached prefix. */
  cacheable: number
}

/**
 * Checks what a prompt cache needs: that each request of one conversation is
 * an extension of the one before, with the same tools and system prompt and
 * the earlier messages unchanged. Any change there makes the provider read
 * the whole conversation again at full price.
 */
export function checkPromptPrefix(props: { requests: RecordedRequest[] }): {
  report: PrefixReport
} {
  const report: PrefixReport = {
    requests: props.requests.length,
    systemChanged: 0,
    toolsChanged: 0,
    historyRewritten: 0,
    cacheable: 0,
  }
  props.requests.forEach((request, index) => {
    const previous = props.requests[index - 1]
    if (!previous) return
    const systemSame = same({
      left: systemText({ system: previous.system }),
      right: systemText({ system: request.system }),
    })
    const toolsSame = same({ left: previous.tools, right: request.tools })
    const historyKept =
      request.messages.length >= previous.messages.length &&
      same({
        left: normalizeMessages({ messages: previous.messages }),
        right: normalizeMessages({
          messages: request.messages.slice(0, previous.messages.length),
        }),
      })
    if (!systemSame) report.systemChanged += 1
    if (!toolsSame) report.toolsChanged += 1
    if (!historyKept) report.historyRewritten += 1
    if (systemSame && toolsSame && historyKept) report.cacheable += 1
  })
  return { report }
}
