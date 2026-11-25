import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  FEATURE_MANAGER_AGENT_TYPE_ID,
  FEATURE_MANAGER_AGENT_TYPE_PROMPT,
  LEGACY_AGENT_CENTER_ASSISTANT_NAME,
  LEGACY_AGENT_CENTER_ASSISTANT_TYPE_ID,
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  SETUP_ASSISTANT_AGENT_TYPE_PROMPT,
  agentTypeInputSchema,
  agentTypeSchema,
  agentTypeUpdateInputSchema,
  agentTypesFileSchema,
  type AgentType,
  type AgentTypeInput,
  type AgentTypeUpdateInput,
} from '../../../schemas/agentType.schema'
import { defaultAgentModelSettings } from '../../../lib/agentModels'
import { FeatureManagerError, ERROR_CODES } from '../../errors/FeatureManagerError'
// Static import: a runtime import() inside a running Vite dev server fails with
// "Vite module runner has been closed". Both modules only call each other at
// request time, so the module cycle is safe.
import { referencedAgentTypeIds } from '../agentConversations/agentConversations'

import type { z } from 'zod'

const settingsDirectory = (props: { root: string }): string =>
  join(props.root, '.feature-manager')
const typesFile = (props: { root: string }): string =>
  join(settingsDirectory(props), 'agent-types.json')

const builtInTimestamp = '2025-01-01T00:00:00.000Z'

export type AgentTypesView = {
  types: AgentType[]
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
    throw new FeatureManagerError({ code: ERROR_CODES.invalidArguments, message })
  }
  return result.data
}

export function builtInFeatureManagerAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: FEATURE_MANAGER_AGENT_TYPE_ID,
    name: 'Feature Manager',
    description:
      'Built-in, feature-bound agent that plans, implements, and verifies one feature. It always loads the feature briefing and never runs general repository conversations.',
    systemPrompt: FEATURE_MANAGER_AGENT_TYPE_PROMPT,
    // Feature agents choose their own model and effort per agent. These values
    // only give the built-in type a truthful display default.
    defaultModelId: defaultAgentModelSettings.defaultModelId,
    defaultEffort: defaultAgentModelSettings.defaultEffort,
    builtIn: true,
    instructionProfile: 'feature' as const,
    requiresFeature: true,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

/** Startable types do not require a feature. */
export function builtInTaskAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: 'task',
    name: 'Task',
    description:
      'One scoped task at the repository root. Tell it what to do; it does the work, runs the checks, and reports back. No plan, no approvals.',
    systemPrompt:
      'Do the one task the user gives you, run the checks that matter, and report what changed and what you verified.',
    defaultModelId: 'gpt-6.1-terra',
    defaultEffort: 'medium',
    builtIn: true,
    requiresFeature: false,
    instructionProfile: 'task',
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

export function builtInSetupAssistantAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: SETUP_ASSISTANT_AGENT_TYPE_ID,
    name: 'Agent Center Assistant',
    description:
      'Built-in assistant for project setup, Agent Center questions, troubleshooting, upgrades, and fixes or improvements to the Agent Center app itself. It owns the setup conversation on every project page.',
    systemPrompt: SETUP_ASSISTANT_AGENT_TYPE_PROMPT,
    defaultModelId: defaultAgentModelSettings.defaultModelId,
    defaultEffort: defaultAgentModelSettings.defaultEffort,
    builtIn: true,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

export function isStartableAgentType(props: { type: AgentType }): boolean {
  return !props.type.requiresFeature
}

export const isLegacyAgentCenterAssistantName = (name: string): boolean =>
  name.trim().toLowerCase() === LEGACY_AGENT_CENTER_ASSISTANT_NAME.toLowerCase()

const isLegacyAgentCenterAssistant = (type: AgentType): boolean =>
  type.id === LEGACY_AGENT_CENTER_ASSISTANT_TYPE_ID ||
  isLegacyAgentCenterAssistantName(type.name)

/**
 * The built-in type always wins over any stored copy. A stored copy is dropped
 * instead of trusted, so hand-editing the file cannot rewrite or remove the
 * Feature Manager type.
 */
const normalizeTypes = (props: { types: AgentType[] }): AgentType[] => {
  const seen = new Set<string>([FEATURE_MANAGER_AGENT_TYPE_ID])
  const custom = props.types.filter((type) => {
    if (type.id === FEATURE_MANAGER_AGENT_TYPE_ID) return false
    if (type.id === SETUP_ASSISTANT_AGENT_TYPE_ID) return false
    // The former Agent Center Assistant is now part of the built-in setup
    // assistant. Historical conversations keep their snapshots; the type is
    // not startable or editable as a duplicate.
    if (isLegacyAgentCenterAssistant(type)) return false
    if (type.id === 'task' && type.requiresFeature === false && type.builtIn) return false
    if (seen.has(type.id)) return false
    seen.add(type.id)
    return true
  })
  return [
    builtInFeatureManagerAgentType(),
    builtInSetupAssistantAgentType(),
    builtInTaskAgentType(),
    ...custom,
  ]
}

const writeTypesFile = async (props: {
  root: string
  types: AgentType[]
}): Promise<void> => {
  const parsed = agentTypesFileSchema.parse({ schemaVersion: 1, types: props.types })
  const directory = settingsDirectory(props)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  await chmod(directory, 0o700).catch(() => undefined)
  const target = typesFile(props)
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(temporary, `${JSON.stringify(parsed, null, 2)}\n`, { mode: 0o600 })
  await chmod(temporary, 0o600).catch(() => undefined)
  await rename(temporary, target)
}

export async function readAgentTypes(props: {
  root: string
}): Promise<{ types: AgentType[]; file: string }> {
  const file = typesFile(props)
  let raw: string
  try {
    raw = await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {
        types: [
          builtInFeatureManagerAgentType(),
          builtInSetupAssistantAgentType(),
          builtInTaskAgentType(),
        ],
        file,
      }
    }
    throw error
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new FeatureManagerError({
      code: ERROR_CODES.internal,
      message: `Agent types at ${file} are not valid JSON. Fix or remove .feature-manager/agent-types.json before retrying.`,
      details: { file },
    })
  }
  const result = agentTypesFileSchema.safeParse(parsed)
  if (!result.success) {
    throw new FeatureManagerError({
      code: ERROR_CODES.internal,
      message: `Agent types at ${file} are invalid: ${result.error.issues
        .slice(0, 8)
        .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
        .join('; ')}`,
      details: { file },
    })
  }
  return { types: normalizeTypes({ types: result.data.types }), file }
}

export async function listAgentTypes(props: {
  root: string
  includeArchived?: boolean
}): Promise<AgentTypesView> {
  const { types } = await readAgentTypes({ root: props.root })
  return {
    types: props.includeArchived ? types : types.filter((type) => !type.archivedAt),
  }
}

export async function getAgentType(props: {
  root: string
  id: string
}): Promise<AgentType> {
  const { types } = await readAgentTypes({ root: props.root })
  const type = types.find((candidate) => candidate.id === props.id)
  if (!type) {
    throw new FeatureManagerError({
      code: ERROR_CODES.selectionNotFound,
      message: `Agent type ${props.id} no longer exists.`,
    })
  }
  return type
}

const slugify = (props: { value: string }): string => {
  const slug = props.value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  if (!slug || slug === FEATURE_MANAGER_AGENT_TYPE_ID) return 'agent-type'
  return slug
}

const nextTypeId = (props: { types: AgentType[]; candidate: string }): string => {
  const ids = new Set(props.types.map((type) => type.id))
  let id = props.candidate
  let suffix = 2
  while (ids.has(id)) {
    id = `${props.candidate}-${suffix}`
    suffix += 1
  }
  return id
}

export async function createAgentType(props: {
  root: string
  input: AgentTypeInput | unknown
}): Promise<{ type: AgentType; types: AgentType[] }> {
  const input = parseOrThrow({
    schema: agentTypeInputSchema,
    value: props.input,
    fallbackMessage: 'The agent type is invalid.',
  })
  if (isLegacyAgentCenterAssistantName(input.name)) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message:
        'Agent Center assistance is part of the built-in Agent Center Assistant. Start that type instead.',
    })
  }
  const { types } = await readAgentTypes({ root: props.root })
  const now = new Date().toISOString()
  const type = agentTypeSchema.parse({
    id: nextTypeId({ types, candidate: slugify({ value: input.name }) }),
    name: input.name,
    description: input.description ?? '',
    systemPrompt: input.systemPrompt,
    defaultModelId: input.defaultModelId,
    defaultEffort: input.defaultEffort,
    builtIn: false,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: now,
    updatedAt: now,
  })
  const next = [...types, type]
  await writeTypesFile({ root: props.root, types: next })
  return { type, types: next }
}

export async function updateAgentType(props: {
  root: string
  id: string
  input: AgentTypeUpdateInput | unknown
}): Promise<{ type: AgentType; types: AgentType[] }> {
  const input = parseOrThrow({
    schema: agentTypeUpdateInputSchema,
    value: props.input,
    fallbackMessage: 'The agent type change is invalid.',
  })
  const { types } = await readAgentTypes({ root: props.root })
  const existing = types.find((candidate) => candidate.id === props.id)
  if (!existing) {
    throw new FeatureManagerError({
      code: ERROR_CODES.selectionNotFound,
      message: `Agent type ${props.id} no longer exists.`,
    })
  }
  if (existing.builtIn) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: 'The built-in Feature Manager type cannot be edited.',
    })
  }
  const type = agentTypeSchema.parse({
    ...existing,
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.description !== undefined ? { description: input.description } : {}),
    ...(input.systemPrompt !== undefined ? { systemPrompt: input.systemPrompt } : {}),
    ...(input.defaultModelId !== undefined
      ? { defaultModelId: input.defaultModelId }
      : {}),
    ...(input.defaultEffort !== undefined ? { defaultEffort: input.defaultEffort } : {}),
    updatedAt: new Date().toISOString(),
  })
  const next = types.map((candidate) => (candidate.id === props.id ? type : candidate))
  await writeTypesFile({ root: props.root, types: next })
  return { type, types: next }
}

export async function setAgentTypeArchived(props: {
  root: string
  id: string
  archived: boolean
}): Promise<{ type: AgentType; types: AgentType[] }> {
  const { types } = await readAgentTypes({ root: props.root })
  const existing = types.find((candidate) => candidate.id === props.id)
  if (!existing) {
    throw new FeatureManagerError({
      code: ERROR_CODES.selectionNotFound,
      message: `Agent type ${props.id} no longer exists.`,
    })
  }
  if (existing.builtIn) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: 'The built-in Feature Manager type cannot be archived.',
    })
  }
  const type = agentTypeSchema.parse({
    ...existing,
    archivedAt: props.archived ? new Date().toISOString() : undefined,
    updatedAt: new Date().toISOString(),
  })
  const next = types.map((candidate) => (candidate.id === props.id ? type : candidate))
  await writeTypesFile({ root: props.root, types: next })
  return { type, types: next }
}

export async function deleteAgentType(props: {
  root: string
  id: string
}): Promise<{ types: AgentType[] }> {
  const { types } = await readAgentTypes({ root: props.root })
  const existing = types.find((candidate) => candidate.id === props.id)
  if (!existing) {
    throw new FeatureManagerError({
      code: ERROR_CODES.selectionNotFound,
      message: `Agent type ${props.id} no longer exists.`,
    })
  }
  if (existing.builtIn) {
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: 'The built-in Feature Manager type cannot be deleted.',
    })
  }
  const referenced = await referencedAgentTypeIds({ root: props.root })
  if (referenced.has(props.id)) {
    throw new FeatureManagerError({
      code: ERROR_CODES.conflict,
      message:
        'This agent type is used by existing conversations. Archive it instead of deleting it.',
    })
  }
  const next = types.filter((candidate) => candidate.id !== props.id)
  await writeTypesFile({ root: props.root, types: next })
  return { types: next }
}
