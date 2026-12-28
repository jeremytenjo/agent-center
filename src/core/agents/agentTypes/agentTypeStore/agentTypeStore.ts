import { join, resolve } from 'node:path'
import type { z } from 'zod'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'
import {
  type AgentType,
  LEGACY_FEATURE_AGENT_TYPE_ID,
  LEGACY_CONTENT_AGENT_TYPE_ID,
  agentTypesFileSchema,
  MANAGER_AGENT_TYPE_ID,
  LEGACY_AGENT_CENTER_ASSISTANT_NAME,
  LEGACY_AGENT_CENTER_ASSISTANT_TYPE_ID,
  FEATURE_AGENT_TYPE_ID,
} from '../../../../schemas/agentType.schema'
import { builtInAgentTypes } from '../builtInAgentTypes/builtInAgentTypes'
import { mkdir, chmod, writeFile, rename, readFile, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { globalProviderRoot } from '../../providerSource/providerSource'
import { resolveUserDataDirectory } from '../../../storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { readProjects } from '../../../repositories/readProjects/readProjects'
import type { AgentTypeLayer } from '../agentTypes'
import { projectDataDirectory } from '../../../storage/projectDataDirectory/projectDataDirectory'
import { readAgentTypeFiles, writeAgentTypeFiles } from '../agentTypeFiles/agentTypeFiles'

const settingsDirectory = (props: { root: string }): string =>
  join(props.root, '.agent-center')

export const typesFile = (props: { root: string }): string =>
  join(settingsDirectory(props), 'agent-types.json')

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

/**
 * A settings root inside Agent Center's app data (the global settings root)
 * keeps its types in `.agent-center/agent-types.json`. A project keeps them as
 * tracked files in `agent-types/` beside agent-center.config.ts.
 */
const storesTypesInApp = (props: { root: string }): boolean =>
  projectDataDirectory({ root: props.root }) ===
  join(resolve(props.root), '.agent-center')

export const writeTypesFile = async (props: {
  root: string
  types: AgentType[]
}): Promise<void> => {
  const parsed = agentTypesFileSchema.parse({
    schemaVersion: 1,
    types: customTypes({ types: props.types }),
  })
  if (!storesTypesInApp(props)) {
    const globalRoot = globalTypesRoot(props)
    const globalIds = new Set(
      globalRoot
        ? (await readStoredTypes({ root: globalRoot })).map((type) => type.id)
        : [],
    )
    await writeAgentTypeFiles({ root: props.root, types: parsed.types, globalIds })
    await rm(typesFile(props), { force: true })
    return
  }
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
export async function readStoredTypes(props: { root: string }): Promise<AgentType[]> {
  if (!storesTypesInApp(props)) {
    const files = await readAgentTypeFiles(props)
    // Types still in the legacy JSON file are read until the next save moves them.
    const legacy = await readJsonTypes(props)
    const ids = new Set(files.map((type) => type.id))
    return customTypes({
      types: [...files, ...legacy.filter((type) => !ids.has(type.id))],
    })
  }
  return readJsonTypes(props)
}

async function readJsonTypes(props: { root: string }): Promise<AgentType[]> {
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
export function globalTypesRoot(props: { root: string }): string | null {
  const global = globalProviderRoot().root
  if (!global || resolve(global) === resolve(props.root)) return null
  return global
}

export function settingsRootFor(props: { root: string; layer: AgentTypeLayer }): string {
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

/** Every registered project root, for checks that span projects. */
export function registeredProjectRoots(): string[] {
  const { userDataDirectory } = resolveUserDataDirectory({})
  const { projects } = readProjects({
    file: join(userDataDirectory, 'projects.json'),
    legacyFile: join(userDataDirectory, 'project.json'),
  })
  return projects.map((project) => project.path)
}

/**
 * The id a stored custom type that used `manager` before the built-in existed
 * moves to. It keeps its name, prompt, and settings, and the next save writes
 * it under this id, so the user's type is never dropped. It never gains the
 * built-in Manager's capabilities.
 */
export const RELOCATED_CUSTOM_MANAGER_TYPE_ID = 'custom-manager'

export const relocateCustomManager = (props: { types: AgentType[] }): AgentType[] => {
  if (!props.types.some((type) => type.id === MANAGER_AGENT_TYPE_ID)) return props.types
  const ids = new Set(props.types.map((type) => type.id))
  const id = nextTypeId({ ids, candidate: RELOCATED_CUSTOM_MANAGER_TYPE_ID })
  return props.types.map((type) =>
    type.id === MANAGER_AGENT_TYPE_ID ? { ...type, id } : type,
  )
}

export const isLegacyAgentCenterAssistantName = (name: string): boolean =>
  name.trim().toLowerCase() === LEGACY_AGENT_CENTER_ASSISTANT_NAME.toLowerCase()

export const isLegacyAgentCenterAssistant = (type: AgentType): boolean =>
  type.id === LEGACY_AGENT_CENTER_ASSISTANT_TYPE_ID ||
  isLegacyAgentCenterAssistantName(type.name)

export const slugify = (props: { value: string }): string => {
  const slug = props.value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  if (!slug || slug === FEATURE_AGENT_TYPE_ID || slug === LEGACY_FEATURE_AGENT_TYPE_ID)
    return 'agent-type'
  return slug
}

export const nextTypeId = (props: { ids: Set<string>; candidate: string }): string => {
  let id = props.candidate
  let suffix = 2
  while (props.ids.has(id)) {
    id = `${props.candidate}-${suffix}`
    suffix += 1
  }
  return id
}
