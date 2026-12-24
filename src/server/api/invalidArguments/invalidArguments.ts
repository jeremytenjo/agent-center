import type { z } from 'zod'

import { AgentCenterError, ERROR_CODES } from '../../../core/errors/AgentCenterError'

/** Runs an operation, reporting its failure as invalid arguments with its message. */
export async function invalidOnFailure<T>(
  fallback: string,
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: error instanceof Error ? error.message : fallback,
    })
  }
}

/** Parses a request body, answering invalid arguments with the given message. */
export function parseOrInvalid<T extends z.ZodType>(props: {
  schema: T
  body: unknown
  message: string
}): z.infer<T> {
  const parsed = props.schema.safeParse(props.body)
  if (!parsed.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: props.message,
    })
  return parsed.data
}
