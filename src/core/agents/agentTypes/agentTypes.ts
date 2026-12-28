import { FEATURE_AGENT_TYPE_ID, type AgentType } from '../../../schemas/agentType.schema'

import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
// Static import: a runtime import() inside a running Vite dev server fails with
// "Vite module runner has been closed". Both modules only call each other at
// request time, so the module cycle is safe.
import { agentTypeConversationCounts } from '../agentConversations/agentConversationGroups/agentConversationGroups'

import { builtInAgentTypes } from './builtInAgentTypes/builtInAgentTypes'
import { projectAgentTypesDirectory } from './agentTypeFiles/agentTypeFiles'
import {
  settingsRootFor,
  readStoredTypes,
  typesFile,
  globalTypesRoot,
  registeredProjectRoots,
} from './agentTypeStore/agentTypeStore'

export type AgentTypesView = {
  types: AgentType[]
}

/** Every type but the Feature Agent starts from New Agent without a feature. */
export function isStartableAgentType(props: { type: AgentType }): boolean {
  return props.type.id !== FEATURE_AGENT_TYPE_ID && !props.type.requiresFeature
}

/** Where a type in a merged list comes from. */
export type AgentTypeOrigin = 'built-in' | 'global' | 'project'

/** The settings an edit writes to: Agent Center settings or one project. */
export type AgentTypeLayer = 'global' | 'project'

export type AgentTypeOrigins = Record<
  string,
  { origin: AgentTypeOrigin; overridesGlobal?: boolean }
>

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
    file: (await projectAgentTypesDirectory(props)).directory,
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
