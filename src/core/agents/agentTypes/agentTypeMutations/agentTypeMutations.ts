import {
  type AgentType,
  type AgentTypeInput,
  agentTypeInputSchema,
  agentTypeSchema,
  type AgentTypeUpdateInput,
  agentTypeUpdateInputSchema,
} from '../../../../schemas/agentType.schema'
import {
  writeTypesFile,
  settingsRootFor,
  parseOrThrow,
  readStoredTypes,
  registeredProjectRoots,
} from '../agentTypeStore/agentTypeStore'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'
import { referencedAgentTypeIds } from '../../agentConversations/agentConversationGroups/agentConversationGroups'
import { type AgentTypeOrigins, type AgentTypeLayer, readAgentTypes } from '../agentTypes'
import { isLegacyAgentCenterAssistantName } from '../agentTypeStore/agentTypeStore'
import { nextTypeId, slugify } from '../agentTypeStore/agentTypeStore'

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
