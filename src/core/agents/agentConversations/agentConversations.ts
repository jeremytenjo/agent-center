import { projectDataDirectory } from '../../storage/projectDataDirectory/projectDataDirectory'
import {
  permanentlyDeleteActivityContext,
  queueActivity,
} from '../../activity/activityQueue/activityQueue'
import {
  projectConversationActivity,
  validateProjectedActivity,
} from '../../activity/activityProjection/activityProjection'
import { randomUUID } from 'node:crypto'
import { lstat, readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'

import {
  agentConversationInputSchema,
  agentConversationSchema,
  agentConversationUpdateInputSchema,
  CONTENT_AGENT_TYPE_ID,
  CUSTOM_AGENT_CREATOR_TYPE_ID,
  PERSONAL_ASSISTANT_TYPE_ID,
  DATABASE_UPDATE_AGENT_TYPE_ID,
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  type AgentConversation,
  type AgentConversationInput,
  type AgentConversationUpdateInput,
} from '../../../schemas/agentType.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { resolveAgentTypeModelDefault } from '../agentModelSettings/agentModelSettings'
import { readAgentTypes } from '../agentTypes/agentTypes'
import { SCHEDULED_AGENT_TYPE_ID } from '../../../modules/scheduledAgents/core/scheduledAgentType/scheduledAgentType'
import { readProjectConfig } from '../../repositories/projectConfig/projectConfig'

import {
  conversationsDirectory,
  parseConversation,
  readConversation,
  parseOrThrow,
  assertConversationId,
  writeConversationFile,
  conversationFile,
} from './agentConversationStore/agentConversationStore'
import { summarizeAgentConversation } from './agentConversationGroups/agentConversationGroups'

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

export type AgentConversationRuntimePatch = {
  threadId?: string | null
  dshSessionId?: string | null
  workingSince?: string | null
  lastError?: string | null
  lastActivityAt?: string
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
    // Agent Creator, Personal Assistant, Scheduled, Agent Center Assistant and Task run in the checkout.
    agentWorktree:
      props.agentWorktree ??
      (input.subject ||
      (type.builtIn &&
        (type.id === DATABASE_UPDATE_AGENT_TYPE_ID ||
          type.id === CONTENT_AGENT_TYPE_ID ||
          type.id === CUSTOM_AGENT_CREATOR_TYPE_ID ||
          type.id === PERSONAL_ASSISTANT_TYPE_ID ||
          type.id === SCHEDULED_AGENT_TYPE_ID ||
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
  await rm(
    join(
      projectDataDirectory({ root: props.root }),
      'conversation-attachments',
      props.id,
    ),
    {
      recursive: true,
      force: true,
    },
  ).catch(() => undefined)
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
