import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import {
  FEATURE_AGENT_TYPE_ID,
  FEATURE_AGENT_TYPE_PROMPT,
  LEGACY_FEATURE_AGENT_TYPE_ID,
  CONTENT_AGENT_TYPE_ID,
  CONTENT_AGENT_TYPE_PROMPT,
  CUSTOM_AGENT_CREATOR_TYPE_ID,
  CUSTOM_AGENT_CREATOR_TYPE_PROMPT,
  DATABASE_UPDATE_AGENT_TYPE_ID,
  DATABASE_UPDATE_AGENT_TYPE_PROMPT,
  LEGACY_CONTENT_AGENT_TYPE_ID,
  LEGACY_AGENT_CENTER_ASSISTANT_NAME,
  LEGACY_AGENT_CENTER_ASSISTANT_TYPE_ID,
  MANAGER_AGENT_TYPE_ID,
  PERSONAL_ASSISTANT_TYPE_ID,
  PERSONAL_ASSISTANT_TYPE_PROMPT,
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  SETUP_ASSISTANT_AGENT_TYPE_PROMPT,
  agentTypeInputSchema,
  agentTypeSchema,
  builtInAgentTypeModels,
  agentTypeUpdateInputSchema,
  agentTypesFileSchema,
  type AgentType,
  type AgentTypeInput,
  type AgentTypeUpdateInput,
} from '../../../schemas/agentType.schema'
import { defaultAgentModelSettings } from '../../../modules/providers/core/agentModels/agentModels'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
// Static import: a runtime import() inside a running Vite dev server fails with
// "Vite module runner has been closed". Both modules only call each other at
// request time, so the module cycle is safe.
import {
  agentTypeConversationCounts,
  referencedAgentTypeIds,
} from '../agentConversations/agentConversationGroups/agentConversationGroups'
import { buildManagerAgentPrompt } from '../managerAgentPrompt/managerAgentPrompt'
import { globalProviderRoot } from '../providerSource/providerSource'
import { readProjects } from '../../repositories/readProjects/readProjects'
import { resolveUserDataDirectory } from '../../storage/resolveUserDataDirectory/resolveUserDataDirectory'

import type { z } from 'zod'

const settingsDirectory = (props: { root: string }): string =>
  join(props.root, '.agent-center')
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
    throw new AgentCenterError({ code: ERROR_CODES.invalidArguments, message })
  }
  return result.data
}

export function builtInFeatureAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: FEATURE_AGENT_TYPE_ID,
    name: 'Feature Agent',
    description:
      'Builds one planned feature end to end: it claims the tasks, implements them, records evidence, and verifies the work so you can approve the merge.',
    systemPrompt: FEATURE_AGENT_TYPE_PROMPT,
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
      'Does one job you describe, such as a fix or a small change, without a feature plan or approvals. It runs the checks and reports what changed.',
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
      'Helps with Agent Center itself: setting up a project, answering questions, troubleshooting, upgrading, and fixing or improving the app.',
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

export function builtInContentAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: CONTENT_AGENT_TYPE_ID,
    name: 'Content Agent',
    description:
      'Turns your development work into content. Every Content Studio post has its own Content Agent chat that drafts and edits the post with you.',
    systemPrompt: CONTENT_AGENT_TYPE_PROMPT,
    defaultModelId: defaultAgentModelSettings.defaultModelId,
    defaultEffort: defaultAgentModelSettings.defaultEffort,
    builtIn: true,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

export function builtInManagerAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: MANAGER_AGENT_TYPE_ID,
    name: 'Manager',
    description: 'Plan, delegate, coordinate, and review implementations.',
    systemPrompt: buildManagerAgentPrompt().prompt,
    defaultModelId: defaultAgentModelSettings.defaultModelId,
    defaultEffort: defaultAgentModelSettings.defaultEffort,
    builtIn: true,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

export function builtInDatabaseUpdateAgentType(): AgentType {
  return agentTypeSchema.parse({
    id: DATABASE_UPDATE_AGENT_TYPE_ID,
    name: 'Database Update Agent',
    description:
      'Brings Agent Center up to a shared database that a newer build migrated: finds the migrations, gets them onto main, and updates Agent Center.',
    systemPrompt: DATABASE_UPDATE_AGENT_TYPE_PROMPT,
    defaultModelId: defaultAgentModelSettings.defaultModelId,
    defaultEffort: defaultAgentModelSettings.defaultEffort,
    builtIn: true,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

export function builtInCustomAgentCreatorType(): AgentType {
  return agentTypeSchema.parse({
    id: CUSTOM_AGENT_CREATOR_TYPE_ID,
    name: 'Custom Agent Creator',
    description:
      'Helps you design a custom agent type for this project: it asks what the agent should do, drafts its prompt and defaults, and saves the type once you approve.',
    systemPrompt: CUSTOM_AGENT_CREATOR_TYPE_PROMPT,
    defaultModelId: builtInAgentTypeModels[CUSTOM_AGENT_CREATOR_TYPE_ID].modelId,
    defaultEffort: builtInAgentTypeModels[CUSTOM_AGENT_CREATOR_TYPE_ID].effort,
    builtIn: true,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

export function builtInPersonalAssistantType(): AgentType {
  return agentTypeSchema.parse({
    id: PERSONAL_ASSISTANT_TYPE_ID,
    name: 'Personal Assistant',
    description:
      'Your global assistant across all projects. Runs Jobs, answers questions from your projects and Gmail, and stays reachable from your phone.',
    systemPrompt: PERSONAL_ASSISTANT_TYPE_PROMPT,
    defaultModelId: defaultAgentModelSettings.defaultModelId,
    defaultEffort: defaultAgentModelSettings.defaultEffort,
    builtIn: true,
    instructionProfile: 'general' as const,
    requiresFeature: false,
    createdAt: builtInTimestamp,
    updatedAt: builtInTimestamp,
  })
}

const builtInAgentTypes = (): AgentType[] => [
  builtInFeatureAgentType(),
  builtInSetupAssistantAgentType(),
  builtInTaskAgentType(),
  builtInContentAgentType(),
  builtInManagerAgentType(),
  builtInDatabaseUpdateAgentType(),
  builtInCustomAgentCreatorType(),
  builtInPersonalAssistantType(),
]

/**
 * The id a stored custom type that used `manager` before the built-in existed
 * moves to. It keeps its name, prompt, and settings, and the next save writes
 * it under this id, so the user's type is never dropped. It never gains the
 * built-in Manager's capabilities.
 */
export const RELOCATED_CUSTOM_MANAGER_TYPE_ID = 'custom-manager'

const relocateCustomManager = (props: { types: AgentType[] }): AgentType[] => {
  if (!props.types.some((type) => type.id === MANAGER_AGENT_TYPE_ID)) return props.types
  const ids = new Set(props.types.map((type) => type.id))
  const id = nextTypeId({ ids, candidate: RELOCATED_CUSTOM_MANAGER_TYPE_ID })
  return props.types.map((type) =>
    type.id === MANAGER_AGENT_TYPE_ID ? { ...type, id } : type,
  )
}

/** Every type but the Feature Agent starts from New Agent without a feature. */
export function isStartableAgentType(props: { type: AgentType }): boolean {
  return props.type.id !== FEATURE_AGENT_TYPE_ID && !props.type.requiresFeature
}

export const isLegacyAgentCenterAssistantName = (name: string): boolean =>
  name.trim().toLowerCase() === LEGACY_AGENT_CENTER_ASSISTANT_NAME.toLowerCase()

const isLegacyAgentCenterAssistant = (type: AgentType): boolean =>
  type.id === LEGACY_AGENT_CENTER_ASSISTANT_TYPE_ID ||
  isLegacyAgentCenterAssistantName(type.name)

/** Where a type in a merged list comes from. */
export type AgentTypeOrigin = 'built-in' | 'global' | 'project'

/** The settings an edit writes to: Agent Center settings or one project. */
export type AgentTypeLayer = 'global' | 'project'

export type AgentTypeOrigins = Record<
  string,
  { origin: AgentTypeOrigin; overridesGlobal?: boolean }
>

/**
 * Stored custom types, without the built-ins. A stored built-in copy is
 * dropped instead of trusted, so hand-editing a file cannot rewrite or remove
 * a built-in type. Only the built-in Feature Agent is bound to a feature: a
 * stored type never requires one, whatever its file says.
 */
const customTypes = (props: { types: AgentType[] }): AgentType[] => {
  const builtInIds = new Set(builtInAgentTypes().map((type) => type.id))
  const seen = new Set<string>()
  return keepCustom({
    types: relocateCustomManager({ types: props.types }),
    builtInIds,
    seen,
  }).map((type) =>
    type.requiresFeature || type.builtIn || type.instructionProfile === 'feature'
      ? {
          ...type,
          requiresFeature: false,
          builtIn: false,
          instructionProfile:
            type.instructionProfile === 'feature' ? 'general' : type.instructionProfile,
        }
      : type,
  )
}

const keepCustom = (props: {
  types: AgentType[]
  builtInIds: Set<string>
  seen: Set<string>
}): AgentType[] => {
  const { builtInIds, seen } = props
  return props.types.filter((type) => {
    if (builtInIds.has(type.id) && type.id !== 'task') return false
    if (type.id === LEGACY_FEATURE_AGENT_TYPE_ID) return false
    if (type.id === LEGACY_CONTENT_AGENT_TYPE_ID) return false
    if (type.id === 'task' && type.requiresFeature === false && type.builtIn) return false
    // The former Agent Center Assistant is now part of the built-in setup
    // assistant. Historical conversations keep their snapshots; the type is
    // not startable or editable as a duplicate.
    if (isLegacyAgentCenterAssistant(type)) return false
    if (seen.has(type.id)) return false
    seen.add(type.id)
    return true
  })
}

const writeTypesFile = async (props: {
  root: string
  types: AgentType[]
}): Promise<void> => {
  const parsed = agentTypesFileSchema.parse({
    schemaVersion: 1,
    types: customTypes({ types: props.types }),
  })
  const directory = settingsDirectory(props)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  await chmod(directory, 0o700).catch(() => undefined)
  const target = typesFile(props)
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(temporary, `${JSON.stringify(parsed, null, 2)}\n`, { mode: 0o600 })
  await chmod(temporary, 0o600).catch(() => undefined)
  await rename(temporary, target)
}

/** The custom types one settings root stores, or none when it has no file. */
async function readStoredTypes(props: { root: string }): Promise<AgentType[]> {
  const file = typesFile(props)
  let raw: string
  try {
    raw = await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `Agent types at ${file} are not valid JSON. Fix or remove ${file} before retrying.`,
      details: { file },
    })
  }
  const result = agentTypesFileSchema.safeParse(parsed)
  if (!result.success) {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `Agent types at ${file} are invalid: ${result.error.issues
        .slice(0, 8)
        .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
        .join('; ')}`,
      details: { file },
    })
  }
  return customTypes({ types: result.data.types })
}

/**
 * The root that stores Agent Center's global agent types, or null when this
 * server has no global settings (outside the desktop app) or is itself
 * serving them.
 */
function globalTypesRoot(props: { root: string }): string | null {
  const global = globalProviderRoot().root
  if (!global || resolve(global) === resolve(props.root)) return null
  return global
}

function settingsRootFor(props: { root: string; layer: AgentTypeLayer }): string {
  if (props.layer === 'project') return props.root
  const global = globalProviderRoot().root
  if (!global)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message:
        'Agent Center settings are available when Agent Center runs as the desktop app.',
    })
  return global
}

/**
 * The agent types a root sees. A project sees the built-ins, then Agent
 * Center's global types, then its own: a project type with a global type's id
 * overrides it in that project. The global layer sees the built-ins and the
 * global types.
 */
export async function readAgentTypes(props: {
  root: string
  layer?: AgentTypeLayer
}): Promise<{ types: AgentType[]; file: string; origins: AgentTypeOrigins }> {
  const layer = props.layer ?? 'project'
  const builtIns = builtInAgentTypes()
  const origins: AgentTypeOrigins = Object.fromEntries(
    builtIns.map((type) => [type.id, { origin: 'built-in' as const }]),
  )
  if (layer === 'global') {
    const root = settingsRootFor({ root: props.root, layer })
    const global = await readStoredTypes({ root })
    global.forEach((type) => (origins[type.id] = { origin: 'global' }))
    return { types: [...builtIns, ...global], file: typesFile({ root }), origins }
  }
  const globalRoot = globalTypesRoot(props)
  const global = globalRoot ? await readStoredTypes({ root: globalRoot }) : []
  const own = await readStoredTypes({ root: props.root })
  const ownById = new Map(own.map((type) => [type.id, type]))
  const inherited = global.map((type) => {
    const override = ownById.get(type.id)
    origins[type.id] = override
      ? { origin: 'project', overridesGlobal: true }
      : { origin: 'global' }
    return override ?? type
  })
  const globalIds = new Set(global.map((type) => type.id))
  const projectOnly = own.filter((type) => !globalIds.has(type.id))
  projectOnly.forEach((type) => (origins[type.id] = { origin: 'project' }))
  return {
    types: [...builtIns, ...inherited, ...projectOnly],
    file: typesFile(props),
    origins,
  }
}

export async function listAgentTypes(props: {
  root: string
  layer?: AgentTypeLayer
  includeArchived?: boolean
}): Promise<AgentTypesView & { origins: AgentTypeOrigins }> {
  const { types, origins } = await readAgentTypes(props)
  return {
    types: props.includeArchived ? types : types.filter((type) => !type.archivedAt),
    origins,
  }
}

export async function getAgentType(props: {
  root: string
  id: string
}): Promise<AgentType> {
  const { types } = await readAgentTypes({ root: props.root })
  const type = types.find((candidate) => candidate.id === props.id)
  if (!type) {
    throw new AgentCenterError({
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
  if (!slug || slug === FEATURE_AGENT_TYPE_ID || slug === LEGACY_FEATURE_AGENT_TYPE_ID)
    return 'agent-type'
  return slug
}

const nextTypeId = (props: { ids: Set<string>; candidate: string }): string => {
  let id = props.candidate
  let suffix = 2
  while (props.ids.has(id)) {
    id = `${props.candidate}-${suffix}`
    suffix += 1
  }
  return id
}

type LayerResult = { type: AgentType; types: AgentType[]; origins: AgentTypeOrigins }

/** Writes one layer's stored types, then returns the merged view of the root. */
async function saveLayer(props: {
  root: string
  layer: AgentTypeLayer
  stored: AgentType[]
}): Promise<{ types: AgentType[]; origins: AgentTypeOrigins }> {
  await writeTypesFile({
    root: settingsRootFor({ root: props.root, layer: props.layer }),
    types: props.stored,
  })
  const { types, origins } = await readAgentTypes({
    root: props.root,
    layer: props.layer,
  })
  return { types, origins }
}

export async function createAgentType(props: {
  root: string
  layer?: AgentTypeLayer
  input: AgentTypeInput | unknown
}): Promise<LayerResult> {
  const layer = props.layer ?? 'project'
  const input = parseOrThrow({
    schema: agentTypeInputSchema,
    value: props.input,
    fallbackMessage: 'The agent type is invalid.',
  })
  if (isLegacyAgentCenterAssistantName(input.name)) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message:
        'Agent Center assistance is part of the built-in Agent Center Assistant. Start that type instead.',
    })
  }
  const { types: visible } = await readAgentTypes({ root: props.root, layer })
  // A new global type must not take the id of a type some project defines.
  const ids = new Set(visible.map((type) => type.id))
  const stored = await readStoredTypes({
    root: settingsRootFor({ root: props.root, layer }),
  })
  const now = new Date().toISOString()
  const type = agentTypeSchema.parse({
    id: nextTypeId({ ids, candidate: slugify({ value: input.name }) }),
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
  return {
    type,
    ...(await saveLayer({ root: props.root, layer, stored: [...stored, type] })),
  }
}

/**
 * Applies a change to a type in one layer. In a project, changing a global
 * type saves a project override; the global type itself is unchanged.
 */
async function changeType(props: {
  root: string
  layer: AgentTypeLayer
  id: string
  verb: string
  change: (type: AgentType) => AgentType
}): Promise<LayerResult> {
  const { types } = await readAgentTypes({ root: props.root, layer: props.layer })
  const existing = types.find((candidate) => candidate.id === props.id)
  if (!existing) {
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: `Agent type ${props.id} no longer exists.`,
    })
  }
  if (existing.builtIn) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `The built-in ${existing.name} type cannot be ${props.verb}.`,
    })
  }
  const stored = await readStoredTypes({
    root: settingsRootFor({ root: props.root, layer: props.layer }),
  })
  const type = agentTypeSchema.parse({
    ...props.change(existing),
    updatedAt: new Date().toISOString(),
  })
  const next = stored.some((candidate) => candidate.id === props.id)
    ? stored.map((candidate) => (candidate.id === props.id ? type : candidate))
    : [...stored, type]
  return {
    type,
    ...(await saveLayer({ root: props.root, layer: props.layer, stored: next })),
  }
}

export async function updateAgentType(props: {
  root: string
  layer?: AgentTypeLayer
  id: string
  input: AgentTypeUpdateInput | unknown
}): Promise<LayerResult> {
  const input = parseOrThrow({
    schema: agentTypeUpdateInputSchema,
    value: props.input,
    fallbackMessage: 'The agent type change is invalid.',
  })
  return changeType({
    root: props.root,
    layer: props.layer ?? 'project',
    id: props.id,
    verb: 'edited',
    change: (existing) => ({
      ...existing,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.systemPrompt !== undefined ? { systemPrompt: input.systemPrompt } : {}),
      ...(input.defaultModelId !== undefined
        ? { defaultModelId: input.defaultModelId }
        : {}),
      ...(input.defaultEffort !== undefined
        ? { defaultEffort: input.defaultEffort }
        : {}),
    }),
  })
}

export async function setAgentTypeArchived(props: {
  root: string
  layer?: AgentTypeLayer
  id: string
  archived: boolean
}): Promise<LayerResult> {
  return changeType({
    root: props.root,
    layer: props.layer ?? 'project',
    id: props.id,
    verb: 'archived',
    change: (existing) => ({
      ...existing,
      archivedAt: props.archived ? new Date().toISOString() : undefined,
    }),
  })
}

/** Every registered project root, for checks that span projects. */
function registeredProjectRoots(): string[] {
  const { userDataDirectory } = resolveUserDataDirectory({})
  const { projects } = readProjects({
    file: join(userDataDirectory, 'projects.json'),
    legacyFile: join(userDataDirectory, 'project.json'),
  })
  return projects.map((project) => project.path)
}

/**
 * Deletes a type from one layer. In a project, deleting an override resets the
 * type to its global version; a global type itself is deleted from Agent
 * Center settings. A type a conversation uses is archived instead.
 */
export async function deleteAgentType(props: {
  root: string
  layer?: AgentTypeLayer
  id: string
}): Promise<{ types: AgentType[]; origins: AgentTypeOrigins }> {
  const layer = props.layer ?? 'project'
  const { types, origins } = await readAgentTypes({ root: props.root, layer })
  const existing = types.find((candidate) => candidate.id === props.id)
  if (!existing) {
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: `Agent type ${props.id} no longer exists.`,
    })
  }
  if (existing.builtIn) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `The built-in ${existing.name} type cannot be deleted.`,
    })
  }
  const origin = origins[props.id]
  if (layer === 'project' && origin?.origin === 'global') {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message:
        'This type comes from Agent Center settings. Delete it there, or archive it to hide it in this project.',
    })
  }
  if (!origin?.overridesGlobal) {
    const roots =
      layer === 'global'
        ? [...new Set([props.root, ...registeredProjectRoots()])]
        : [props.root]
    for (const root of roots) {
      const referenced = await referencedAgentTypeIds({ root }).catch(() => new Set())
      if (referenced.has(props.id)) {
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message:
            'This agent type is used by existing conversations. Archive it instead of deleting it.',
        })
      }
    }
  }
  const stored = await readStoredTypes({
    root: settingsRootFor({ root: props.root, layer }),
  })
  return saveLayer({
    root: props.root,
    layer,
    stored: stored.filter((candidate) => candidate.id !== props.id),
  })
}

/**
 * One agent type with where it comes from and how many conversations started
 * from it: in this project, or in every registered project for a global type.
 */
export async function describeAgentType(props: {
  root: string
  layer?: AgentTypeLayer
  id: string
}): Promise<{
  type: AgentType
  origin: AgentTypeOrigins[string]
  conversations: number
}> {
  const layer = props.layer ?? 'project'
  const { types, origins } = await readAgentTypes({ root: props.root, layer })
  const type = types.find((candidate) => candidate.id === props.id)
  if (!type) {
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: `Agent type ${props.id} no longer exists.`,
    })
  }
  const roots =
    layer === 'global'
      ? [...new Set([props.root, ...registeredProjectRoots()])]
      : [props.root]
  let conversations = 0
  for (const root of roots) {
    const counts = await agentTypeConversationCounts({ root }).catch(() => new Map())
    conversations += counts.get(props.id) ?? 0
  }
  return { type, origin: origins[props.id] ?? { origin: 'project' }, conversations }
}
