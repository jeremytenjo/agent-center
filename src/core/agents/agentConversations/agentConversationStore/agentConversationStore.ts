import { projectDataDirectory } from '../../../storage/projectDataDirectory/projectDataDirectory'
import { join } from 'node:path'
import type { z } from 'zod'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'
import {
  agentConversationSchema,
  type AgentConversation,
} from '../../../../schemas/agentType.schema'
import { mkdir, chmod, writeFile, rename, readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

export const messageLimit = 200

export const conversationsDirectory = (props: { root: string }): string =>
  join(projectDataDirectory({ root: props.root }), 'conversations')

export const conversationFile = (props: { root: string; id: string }): string =>
  join(conversationsDirectory(props), `${props.id}.json`)

export const parseOrThrow = <T>(props: {
  schema: z.ZodType<T>
  value: unknown
  fallbackMessage: string
}): T => {
  const result = props.schema.safeParse(props.value)
  if (!result.success) {
    const message =
      result.error.issues.map((issue) => issue.message).join('; ') ||
      props.fallbackMessage
    throw new AgentCenterError({ code: ERROR_CODES.invalidArguments, message })
  }
  return result.data
}

export const assertConversationId = (props: { id: string }): void => {
  const result = agentConversationSchema.shape.id.safeParse(props.id)
  if (!result.success) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'The conversation id is invalid.',
    })
  }
}

export const writeConversationFile = async (props: {
  root: string
  conversation: AgentConversation
}): Promise<void> => {
  const parsed = agentConversationSchema.parse(props.conversation)
  const directory = conversationsDirectory(props)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  await chmod(directory, 0o700).catch(() => undefined)
  const target = conversationFile({ root: props.root, id: parsed.id })
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(temporary, `${JSON.stringify(parsed, null, 2)}\n`, { mode: 0o600 })
  await chmod(temporary, 0o600).catch(() => undefined)
  await rename(temporary, target)
}

export async function readConversation(props: {
  root: string
  id: string
}): Promise<AgentConversation> {
  assertConversationId({ id: props.id })
  const file = conversationFile(props)
  let raw: string
  try {
    raw = await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new AgentCenterError({
        code: ERROR_CODES.selectionNotFound,
        message: 'This conversation no longer exists.',
      })
    }
    throw error
  }
  return parseConversation({ raw, file, expectedId: props.id })
}

export function parseConversation(props: {
  raw: string
  file: string
  expectedId?: string
}): AgentConversation {
  let parsed: unknown
  try {
    parsed = JSON.parse(props.raw)
  } catch {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `The conversation at ${props.file} is not valid JSON. Fix or remove that file; other conversations were not changed.`,
      details: { file: props.file },
    })
  }
  const result = agentConversationSchema.safeParse(parsed)
  if (!result.success) {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `The conversation at ${props.file} is invalid: ${result.error.issues
        .slice(0, 8)
        .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
        .join('; ')}`,
      details: { file: props.file },
    })
  }
  if (props.expectedId && result.data.id !== props.expectedId) {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `The conversation at ${props.file} belongs to "${result.data.id}", not "${props.expectedId}".`,
      details: {
        file: props.file,
        expectedId: props.expectedId,
        actualId: result.data.id,
      },
    })
  }
  return result.data
}
