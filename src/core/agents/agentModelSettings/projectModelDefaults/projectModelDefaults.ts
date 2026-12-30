import { z } from 'zod'
import {
  agentModelTypeDefaultSchema,
  agentModelTypeFallbacksSchema,
  type AgentModelSettings,
} from '../../../../schemas/agentModel.schema'
import { migrateAgentTypeKeys } from '../../../../schemas/agentType.schema'

/** A project's own default choices while it uses global or shared accounts. */
export const projectDefaultsSchema = z
  .object({
    defaultModelId: z.string().min(1).optional(),
    defaultEffort: z.string().trim().min(1).max(40).optional(),
    commitMessageModelId: z.string().min(1).max(64).optional(),
    commitMessageEffort: z.string().trim().min(1).max(40).optional(),
    planningModelId: z.string().min(1).max(64).optional(),
    planningEffort: z.string().trim().min(1).max(40).optional(),
    guideModelId: z.string().min(1).max(64).optional(),
    guideEffort: z.string().trim().min(1).max(40).optional(),
    typeDefaults: z
      .record(z.string().trim().min(1).max(64), agentModelTypeDefaultSchema)
      .transform(migrateAgentTypeKeys)
      .optional(),
    typeFallbacks: z
      .record(z.string().trim().min(1).max(64), agentModelTypeFallbacksSchema)
      .transform(migrateAgentTypeKeys)
      .optional(),
  })
  .strip()

export const defaultKeys = [
  'defaultModelId',
  'defaultEffort',
  'commitMessageModelId',
  'commitMessageEffort',
  'planningModelId',
  'planningEffort',
  'guideModelId',
  'guideEffort',
] as const

/** The project defaults that differ from the ones it inherits. */
export function projectOverrides(props: {
  settings: Partial<AgentModelSettings>
  inherited: AgentModelSettings
}): { overrides: z.infer<typeof projectDefaultsSchema> } {
  const overrides: z.infer<typeof projectDefaultsSchema> = {}
  defaultKeys.forEach((key) => {
    const value = props.settings[key]
    if (value !== undefined && value !== props.inherited[key]) overrides[key] = value
  })
  const typeDefaults = Object.fromEntries(
    Object.entries(props.settings.typeDefaults ?? {}).filter(([typeId, value]) => {
      const inherited = props.inherited.typeDefaults[typeId]
      return inherited?.modelId !== value.modelId || inherited.effort !== value.effort
    }),
  )
  if (Object.keys(typeDefaults).length) overrides.typeDefaults = typeDefaults
  // A type the project cleared keeps an empty list, so it stops inheriting one.
  const typeFallbacks = Object.fromEntries(
    Object.entries(props.settings.typeFallbacks ?? {}).filter(
      ([typeId, list]) =>
        JSON.stringify(props.inherited.typeFallbacks[typeId] ?? []) !==
        JSON.stringify(list),
    ),
  )
  if (Object.keys(typeFallbacks).length) overrides.typeFallbacks = typeFallbacks
  return { overrides: projectDefaultsSchema.parse(overrides) }
}
