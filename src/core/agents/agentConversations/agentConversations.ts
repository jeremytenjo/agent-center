import type { DevelopmentSession } from '../../../schemas/activity.schema'
import {
  permanentlyDeleteActivityContext,
  queueActivity,
} from '../../activity/activityQueue/activityQueue'
import {
  associateActivitySession,
  projectConversationActivity,
  validateProjectedActivity,
} from '../../activity/activityProjection/activityProjection'
import { randomUUID } from 'node:crypto'
import {
  chmod,
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'

import {
  agentConversationInputSchema,
  agentConversationSchema,
  migrateAgentTypeId,
  agentConversationUpdateInputSchema,
  CONTENT_AGENT_TYPE_ID,
  CUSTOM_AGENT_CREATOR_TYPE_ID,
  PERSONAL_ASSISTANT_TYPE_ID,
  DATABASE_UPDATE_AGENT_TYPE_ID,
  MANAGER_AGENT_TYPE_ID,
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  conversationChangeDiffLimit,
  type AgentConversation,
  type AgentConversationInput,
  type AgentConversationMessage,
  type AgentConversationMessageRole,
  type AgentConversationUpdateInput,
  type AgentType,
} from '../../../schemas/agentType.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { resolveAgentTypeModelDefault } from '../agentModelSettings/agentModelSettings'
import {
  readAgentTypes,
  RELOCATED_CUSTOM_MANAGER_TYPE_ID,
} from '../agentTypes/agentTypes'
import { readProjectConfig } from '../../repositories/projectConfig/projectConfig'

import type { z } from 'zod'

const messageLimit = 200

const conversationsDirectory = (props: { root: string }): string =>
  join(props.root, '.agent-center', 'conversations')

const conversationFile = (props: { root: string; id: string }): string =>
  join(conversationsDirectory(props), `${props.id}.json`)

export type AgentConversationReadError = {
  type: 'conversation-read-error'
  file: string
  message: string
}

export type AgentConversationsView = {
  conversations: AgentConversation[]
  errors: AgentConversationReadError[]
}

export type AgentConversationSummary = {
  id: string
  typeId: string
  typeName: string
  /** Set when the conversation was started from a built-in type. */
  typeBuiltIn?: boolean
  title?: string
  modelId: string
  effort: string
  workspaceId?: string
  workspaceBranch?: string
  subject?: AgentConversation['subject']
  messageCount: number
  queuedCount?: number
  workingSince?: string
  lastError?: string
  lastActivityAt?: string
  unread?: boolean
  pinnedAt?: string
  archivedAt?: string
  createdAt: string
  updatedAt: string
}

export type AgentConversationInboxAction =
  | 'read'
  | 'unread'
  | 'pin'
  | 'unpin'
  | 'archive'
  | 'unarchive'

export type AgentConversationGroup = {
  typeId: string
  typeName: string
  archived: boolean
  conversations: AgentConversationSummary[]
}

export type AgentConversationRuntimePatch = {
  threadId?: string | null
  dshSessionId?: string | null
  workingSince?: string | null
  lastError?: string | null
  lastActivityAt?: string
}

const parseOrThrow = <T>(props: {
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

const assertConversationId = (props: { id: string }): void => {
  const result = agentConversationSchema.shape.id.safeParse(props.id)
  if (!result.success) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'The conversation id is invalid.',
    })
  }
}

const writeConversationFile = async (props: {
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

async function readConversation(props: {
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

function parseConversation(props: {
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

export async function listAgentConversations(props: {
  root: string
}): Promise<AgentConversationsView> {
  const directory = conversationsDirectory(props)
  let entries: string[]
  try {
    entries = await readdir(directory)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { conversations: [], errors: [] }
    }
    throw error
  }
  const conversations: AgentConversation[] = []
  const errors: AgentConversationReadError[] = []
  for (const entry of entries.filter((name) => name.endsWith('.json')).sort()) {
    const file = join(directory, entry)
    try {
      const raw = await readFile(file, 'utf8')
      conversations.push(
        parseConversation({ raw, file, expectedId: entry.slice(0, -'.json'.length) }),
      )
    } catch (error) {
      // A corrupt file is reported and skipped. It is never deleted or hidden.
      errors.push({
        type: 'conversation-read-error',
        file,
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }
  conversations.sort((left, right) =>
    (right.lastActivityAt ?? right.updatedAt).localeCompare(
      left.lastActivityAt ?? left.updatedAt,
    ),
  )
  return { conversations, errors }
}

/** Keeps only summaries in memory and re-reads a transcript when its file changes. */
export function createAgentConversationSummaryReader(props: { root: string }) {
  const directory = conversationsDirectory(props)
  const cache = new Map<string, { stamp: string; summary: AgentConversationSummary }>()
  return {
    async list(): Promise<{
      summaries: AgentConversationSummary[]
      errors: AgentConversationReadError[]
    }> {
      const entries = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return []
        throw error
      })
      const files = new Set(entries.filter((name) => name.endsWith('.json')).sort())
      cache.forEach((_, entry) => {
        if (!files.has(entry)) cache.delete(entry)
      })
      const summaries: AgentConversationSummary[] = []
      const errors: AgentConversationReadError[] = []
      for (const entry of files) {
        const file = join(directory, entry)
        try {
          const info = await lstat(file, { bigint: true })
          if (!info.isFile())
            throw new Error('Conversation entries must be regular files.')
          const stamp = `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`
          const previous = cache.get(entry)
          if (previous?.stamp === stamp) {
            summaries.push(previous.summary)
            continue
          }
          const raw = await readFile(file, 'utf8')
          const conversation = parseConversation({
            raw,
            file,
            expectedId: entry.slice(0, -'.json'.length),
          })
          const summary = summarizeAgentConversation({ conversation })
          cache.set(entry, { stamp, summary })
          summaries.push(summary)
        } catch (error) {
          cache.delete(entry)
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue
          errors.push({
            type: 'conversation-read-error',
            file,
            message: error instanceof Error ? error.message : String(error),
          })
        }
      }
      summaries.sort((left, right) =>
        (right.lastActivityAt ?? right.updatedAt).localeCompare(
          left.lastActivityAt ?? left.updatedAt,
        ),
      )
      return { summaries, errors }
    },
  }
}

export async function getAgentConversation(props: {
  root: string
  id: string
}): Promise<AgentConversation> {
  return readConversation({ root: props.root, id: props.id })
}

export async function createAgentConversation(props: {
  root: string
  input: AgentConversationInput | unknown
  /**
   * A server-chosen id, so a creation retried after a crash finds the
   * conversation it already made instead of making a second one.
   */
  id?: string
  /** Server-side worktree choice over the type's rule, as handoff implementations need. */
  agentWorktree?: boolean
}): Promise<AgentConversation> {
  const input = parseOrThrow({
    schema: agentConversationInputSchema,
    value: props.input,
    fallbackMessage: 'The conversation is invalid.',
  })
  if (props.id) {
    assertConversationId({ id: props.id })
    const existing = await readConversation({ root: props.root, id: props.id }).catch(
      () => null,
    )
    if (existing) return existing
  }
  const { types } = await readAgentTypes({ root: props.root })
  const type = types.find((candidate) => candidate.id === input.typeId)
  if (!type) {
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: `Agent type ${input.typeId} no longer exists.`,
    })
  }
  if (type.archivedAt) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message:
        'This agent type is archived. Choose an active type for a new conversation.',
    })
  }
  if (type.requiresFeature) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message:
        'The Agent Center type only starts conversations from a feature. Choose a custom type to start a general conversation.',
    })
  }
  const now = new Date().toISOString()
  const projectConfig = await readProjectConfig({ root: props.root })
  // A project that needs setup can still start a general conversation: the setup
  // agent runs here. Diagnostics leave the config at its defaults.
  // Settings-level defaults override the type definition, so a built-in type
  // can still be pointed at a different model or effort without editing it.
  const resolved = await resolveAgentTypeModelDefault({
    root: props.root,
    typeId: type.id,
    builtIn: Boolean(type.builtIn),
    typeModelId: type.defaultModelId,
    typeEffort: type.defaultEffort,
  })
  const conversation = agentConversationSchema.parse({
    schemaVersion: 1,
    id: props.id ?? randomUUID(),
    typeId: type.id,
    // Snapshot the type so later edits apply only to new conversations.
    typeName: type.name,
    ...(type.builtIn ? { typeBuiltIn: true } : {}),
    systemPrompt: type.systemPrompt,
    modelId: input.modelId ?? resolved.modelId,
    effort: input.effort ?? resolved.effort,
    // Content Agent (so Content Studio shows edits live), Database Update Agent, Custom
    // Agent Creator, Personal Assistant, Agent Center Assistant and Task run in the checkout.
    agentWorktree:
      props.agentWorktree ??
      (input.subject ||
      (type.builtIn &&
        (type.id === DATABASE_UPDATE_AGENT_TYPE_ID ||
          type.id === CONTENT_AGENT_TYPE_ID ||
          type.id === CUSTOM_AGENT_CREATOR_TYPE_ID ||
          type.id === PERSONAL_ASSISTANT_TYPE_ID ||
          type.id === SETUP_ASSISTANT_AGENT_TYPE_ID ||
          type.id === 'task'))
        ? false
        : (projectConfig.config.workspaces?.agentWorktrees ?? false)),
    ...(input.subject ? { subject: input.subject } : {}),
    ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
    ...(input.workspaceBranch ? { workspaceBranch: input.workspaceBranch } : {}),
    ...(input.title ? { title: input.title } : {}),
    messages: [],
    createdAt: now,
    updatedAt: now,
  })
  await writeConversationFile({ root: props.root, conversation })
  await queueActivity({
    root: props.root,
    projectBatch: () =>
      validateProjectedActivity(
        projectConversationActivity({ conversation, observedStart: true }),
      ),
  }).captured
  return conversation
}

export async function updateAgentConversation(props: {
  root: string
  id: string
  input: AgentConversationUpdateInput | unknown
}): Promise<AgentConversation> {
  const input = parseOrThrow({
    schema: agentConversationUpdateInputSchema,
    value: props.input,
    fallbackMessage: 'The conversation change is invalid.',
  })
  const existing = await readConversation({ root: props.root, id: props.id })
  const conversation = agentConversationSchema.parse({
    ...existing,
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.modelId !== undefined ? { modelId: input.modelId } : {}),
    ...(input.effort !== undefined ? { effort: input.effort } : {}),
    updatedAt: new Date().toISOString(),
  })
  await writeConversationFile({ root: props.root, conversation })
  return conversation
}

export async function appendAgentConversationMessages(props: {
  root: string
  id: string
  activitySession?: DevelopmentSession
  messages: {
    role: AgentConversationMessageRole
    text: string
    attachments?: { id: string; name: string }[]
    ctas?: AgentConversationMessage['ctas']
    answers?: AgentConversationMessage['answers']
    changes?: { path: string; kind?: string; diff?: string }[]
    handoff?: AgentConversationMessage['handoff']
  }[]
}): Promise<AgentConversation> {
  if (props.messages.length === 0) {
    return readConversation({ root: props.root, id: props.id })
  }
  const existing = await readConversation({ root: props.root, id: props.id })
  const now = new Date().toISOString()
  const added: AgentConversationMessage[] = props.messages.map((message) => ({
    id: randomUUID(),
    role: message.role,
    text: message.text.slice(0, 40_000),
    ...(message.attachments?.length ? { attachments: message.attachments } : {}),
    ...(message.ctas?.length ? { ctas: message.ctas } : {}),
    ...(message.answers?.length ? { answers: message.answers } : {}),
    ...(message.handoff ? { handoff: message.handoff } : {}),
    ...(message.changes?.length
      ? {
          changes: message.changes.slice(0, 50).map((change) => ({
            path: change.path,
            ...(change.kind ? { kind: change.kind } : {}),
            ...(change.diff
              ? { diff: change.diff.slice(0, conversationChangeDiffLimit) }
              : {}),
          })),
        }
      : {}),
    createdAt: now,
  }))
  const last = added[added.length - 1]
  const combined = [...existing.messages, ...added]
  const evicted = existing.messages.slice(0, Math.max(0, combined.length - messageLimit))
  const conversation = agentConversationSchema.parse({
    ...existing,
    messages: combined.slice(-messageLimit),
    updatedAt: now,
    lastActivityAt: now,
    // An answer to the agent's questions lands mid-turn: the turn keeps its start.
    // A new message also un-settles the conversation so it returns to the active list.
    ...(last.role === 'user' && !last.answers
      ? {
          workingSince: now,
          lastError: undefined,
          unread: undefined,
          archivedAt: undefined,
        }
      : {}),
    ...(last.role === 'agent'
      ? { workingSince: undefined, lastError: undefined, unread: true }
      : {}),
    ...(last.role === 'error'
      ? { workingSince: undefined, lastError: last.text.slice(0, 4_000), unread: true }
      : {}),
  })
  if (evicted.length)
    await queueActivity({
      root: props.root,
      projectBatch: () => {
        const projection = projectConversationActivity({
          conversation: { ...existing, messages: evicted },
          previous: { ...existing, messages: [] },
          sourceTruncated: true,
        })
        return { ...validateProjectedActivity(projection), origin: 'historical' }
      },
    }).captured
  await writeConversationFile({ root: props.root, conversation })
  await queueActivity({
    root: props.root,
    projectBatch: () => {
      const projection = validateProjectedActivity(
        projectConversationActivity({
          conversation: { ...conversation, messages: combined },
          previous: existing,
          sourceTruncated: combined.length > messageLimit,
        }),
      )
      return associateActivitySession({ ...projection, session: props.activitySession })
    },
  }).captured
  return conversation
}

export async function updateAgentConversationMessageCtas(props: {
  root: string
  id: string
  messageId: string
  ctas: NonNullable<AgentConversationMessage['ctas']>
}): Promise<AgentConversation> {
  const existing = await readConversation({ root: props.root, id: props.id })
  if (!existing.messages.some((message) => message.id === props.messageId))
    return existing
  const conversation = agentConversationSchema.parse({
    ...existing,
    messages: existing.messages.map((message) =>
      message.id === props.messageId ? { ...message, ctas: props.ctas } : message,
    ),
    updatedAt: new Date().toISOString(),
  })
  await writeConversationFile({ root: props.root, conversation })
  return conversation
}

export async function updateAgentConversationRuntime(props: {
  root: string
  id: string
  patch: AgentConversationRuntimePatch
}): Promise<AgentConversation> {
  const existing = await readConversation({ root: props.root, id: props.id })
  const clear = (value: string | null | undefined): { value?: string } =>
    value === null ? { value: undefined } : value === undefined ? {} : { value }
  const conversation = agentConversationSchema.parse({
    ...existing,
    ...('threadId' in props.patch ? { threadId: clear(props.patch.threadId).value } : {}),
    ...('dshSessionId' in props.patch
      ? { dshSessionId: clear(props.patch.dshSessionId).value }
      : {}),
    ...('workingSince' in props.patch
      ? { workingSince: clear(props.patch.workingSince).value }
      : {}),
    ...('lastError' in props.patch
      ? { lastError: clear(props.patch.lastError).value }
      : {}),
    ...(props.patch.lastActivityAt !== undefined
      ? { lastActivityAt: props.patch.lastActivityAt }
      : {}),
    updatedAt: new Date().toISOString(),
  })
  await writeConversationFile({ root: props.root, conversation })
  return conversation
}

/**
 * Ties a conversation to what it is about, such as the post a Content Agent
 * conversation created. A conversation already tied to something keeps it.
 */
export async function setAgentConversationSubject(props: {
  root: string
  id: string
  subject: NonNullable<AgentConversation['subject']>
}): Promise<AgentConversation> {
  const existing = await readConversation({ root: props.root, id: props.id })
  if (existing.subject) return existing
  const conversation = agentConversationSchema.parse({
    ...existing,
    subject: props.subject,
    updatedAt: new Date().toISOString(),
  })
  await writeConversationFile({ root: props.root, conversation })
  return conversation
}

/**
 * Delete a stored conversation and its attachment directory. A working
 * conversation must be stopped first so a live runtime never writes into a
 * file that no longer exists.
 */
export async function deleteAgentConversation(props: {
  root: string
  id: string
}): Promise<{ id: string }> {
  const existing = await readConversation({ root: props.root, id: props.id })
  if (existing.workingSince) {
    throw new Error('This conversation is still responding. Stop it before deleting.')
  }
  await permanentlyDeleteActivityContext({ root: props.root, conversationId: props.id })
  await rm(conversationFile({ root: props.root, id: props.id }), { force: true })
  await rm(join(props.root, '.agent-center', 'conversation-attachments', props.id), {
    recursive: true,
    force: true,
  }).catch(() => undefined)
  return { id: props.id }
}

/**
 * Read, pin, and settle are inbox state, not conversation activity, so they
 * never move a conversation in the sidebar order.
 */
export async function updateAgentConversationInbox(props: {
  root: string
  id: string
  action: AgentConversationInboxAction
}): Promise<AgentConversationSummary> {
  const existing = await readConversation({ root: props.root, id: props.id })
  const now = new Date().toISOString()
  const patch: Partial<
    Record<'unread' | 'pinnedAt' | 'archivedAt', string | boolean | undefined>
  > =
    props.action === 'read'
      ? { unread: false }
      : props.action === 'unread'
        ? { unread: true }
        : props.action === 'pin'
          ? { pinnedAt: now }
          : props.action === 'unpin'
            ? { pinnedAt: undefined }
            : props.action === 'archive'
              ? { archivedAt: now }
              : { archivedAt: undefined }
  const conversation = agentConversationSchema.parse({ ...existing, ...patch })
  await writeConversationFile({ root: props.root, conversation })
  return summarizeAgentConversation({ conversation })
}

/**
 * Used by the type store to refuse deleting a type while any conversation
 * references it. Parsing is forgiving: a file with a readable string typeId
 * still protects its type even when the rest of the file is invalid.
 */
export async function referencedAgentTypeIds(props: {
  root: string
}): Promise<Set<string>> {
  return new Set((await agentTypeConversationCounts(props)).keys())
}

/** How many of a root's conversations started from each agent type. */
export async function agentTypeConversationCounts(props: {
  root: string
}): Promise<Map<string, number>> {
  const directory = conversationsDirectory(props)
  const counts = new Map<string, number>()
  let entries: string[]
  try {
    entries = await readdir(directory)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return counts
    throw error
  }
  for (const entry of entries.filter((name) => name.endsWith('.json'))) {
    try {
      const raw = await readFile(join(directory, entry), 'utf8')
      const parsed: unknown = JSON.parse(raw)
      const typeId = (parsed as { typeId?: unknown } | null)?.typeId
      if (typeof typeId === 'string' && typeId) {
        const id = migrateAgentTypeId(typeId)
        counts.set(id, (counts.get(id) ?? 0) + 1)
      }
    } catch {
      // An unreadable file cannot name a type; leave it in place.
    }
  }
  return counts
}

export function summarizeAgentConversation(props: {
  conversation: AgentConversation
}): AgentConversationSummary {
  const { conversation } = props
  return {
    id: conversation.id,
    typeId: conversation.typeId,
    typeName: conversation.typeName,
    ...(conversation.typeBuiltIn ? { typeBuiltIn: true } : {}),
    ...(conversation.title ? { title: conversation.title } : {}),
    modelId: conversation.modelId,
    effort: conversation.effort,
    ...(conversation.workspaceId ? { workspaceId: conversation.workspaceId } : {}),
    ...(conversation.workspaceBranch
      ? { workspaceBranch: conversation.workspaceBranch }
      : {}),
    ...(conversation.subject ? { subject: conversation.subject } : {}),
    messageCount: conversation.messages.length,
    ...(conversation.workingSince ? { workingSince: conversation.workingSince } : {}),
    ...(conversation.lastError ? { lastError: conversation.lastError } : {}),
    ...(conversation.lastActivityAt
      ? { lastActivityAt: conversation.lastActivityAt }
      : {}),
    ...(conversation.unread ? { unread: conversation.unread } : {}),
    ...(conversation.pinnedAt ? { pinnedAt: conversation.pinnedAt } : {}),
    ...(conversation.archivedAt ? { archivedAt: conversation.archivedAt } : {}),
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
  }
}

/**
 * Groups conversations by the type they were started from. Archived types keep
 * their conversations visible, and a conversation whose type was removed still
 * appears under its snapshot name so no conversation is orphaned in the UI.
 */
export function groupAgentConversationsByType(props: {
  types: AgentType[]
  conversations: AgentConversation[]
}): AgentConversationGroup[] {
  return groupAgentConversationSummaries({
    types: props.types,
    summaries: props.conversations.map((conversation) =>
      summarizeAgentConversation({ conversation }),
    ),
  })
}

/**
 * A conversation started from a custom type that used the `manager` id before
 * the built-in Manager existed has no `typeBuiltIn` snapshot. It belongs with
 * the relocated custom type (or, if that is gone, its own legacy group), never
 * under the built-in Manager. This is presentation only: the conversation's
 * snapshot and capabilities are unchanged.
 */
const LEGACY_MANAGER_GROUP_ID = 'legacy-manager'

const groupKeyFor = (props: {
  summary: AgentConversationSummary
  groups: Map<string, AgentConversationGroup>
}): string => {
  const { summary } = props
  if (summary.typeId !== MANAGER_AGENT_TYPE_ID || summary.typeBuiltIn)
    return summary.typeId
  return props.groups.has(RELOCATED_CUSTOM_MANAGER_TYPE_ID)
    ? RELOCATED_CUSTOM_MANAGER_TYPE_ID
    : LEGACY_MANAGER_GROUP_ID
}

export function groupAgentConversationSummaries(props: {
  types: AgentType[]
  summaries: AgentConversationSummary[]
}): AgentConversationGroup[] {
  const groups = new Map<string, AgentConversationGroup>()
  for (const type of props.types) {
    if (type.requiresFeature) continue
    groups.set(type.id, {
      typeId: type.id,
      typeName: type.name,
      archived: Boolean(type.archivedAt),
      conversations: [],
    })
  }
  for (const summary of props.summaries) {
    const key = groupKeyFor({ summary, groups })
    const group = groups.get(key) ?? {
      typeId: key,
      typeName: summary.typeName,
      archived: true,
      conversations: [],
    }
    group.conversations.push(summary)
    groups.set(key, group)
  }
  return [...groups.values()].filter((group) => group.conversations.length > 0)
}
