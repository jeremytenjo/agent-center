import { ERROR_CODES, isAgentCenterError } from '../../core/errors/AgentCenterError'

export type ToolResult = {
  content: { type: 'text'; text: string }[]
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

export function toolResult(props: { data: unknown }): ToolResult {
  const text = JSON.stringify(props.data, null, 2)
  if (props.data && typeof props.data === 'object' && !Array.isArray(props.data)) {
    return {
      content: [{ type: 'text', text }],
      structuredContent: props.data as Record<string, unknown>,
    }
  }
  return { content: [{ type: 'text', text }] }
}

export function toolError(props: { error: unknown }): ToolResult {
  if (isAgentCenterError(props.error)) {
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify(props.error.toJSON(), null, 2) }],
    }
  }
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify(
          {
            error: {
              code: ERROR_CODES.internal,
              message:
                props.error instanceof Error ? props.error.message : String(props.error),
            },
          },
          null,
          2,
        ),
      },
    ],
  }
}

export async function safeTool(props: {
  run: () => Promise<unknown>
}): Promise<ToolResult> {
  try {
    return toolResult({ data: await props.run() })
  } catch (error) {
    if (isAgentCenterError(error)) return toolError({ error })
    return toolError({ error })
  }
}

export function bounded<T>(props: { items: T[]; limit: number }): {
  items: T[]
  total: number
  truncated: boolean
} {
  return {
    items: props.items.slice(0, props.limit),
    total: props.items.length,
    truncated: props.items.length > props.limit,
  }
}

export const MAX_ITEMS = 100
