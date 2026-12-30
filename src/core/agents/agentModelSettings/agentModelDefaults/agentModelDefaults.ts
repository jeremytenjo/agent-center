import type {
  AgentModelSettingsView,
  AgentModelSettings,
  AgentModelTypeDefault,
} from '../../../../schemas/agentModel.schema'
import {
  readAgentModelSettings,
  normalizeSettings,
  writeAgentModelSettings,
  settingsView,
} from '../agentModelSettingsStore/agentModelSettingsStore'
import { agentTypeStartModel } from '../../../../modules/providers/core/agentTypeStartModel/agentTypeStartModel'

export async function setPlanningModel(props: {
  root: string
  id: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === props.id && candidate.enabled,
  )
  if (!model) throw new Error('Choose an enabled model for feature planning.')
  const next = normalizeSettings({ settings: { ...settings, planningModelId: props.id } })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setPlanningEffort(props: {
  root: string
  effort: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === settings.planningModelId,
  )
  const efforts = model?.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  if (!efforts.includes(props.effort))
    throw new Error(`The create feature model supports ${efforts.join(', ')} effort.`)
  const next = normalizeSettings({
    settings: { ...settings, planningEffort: props.effort },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

/**
 * The model and effort a new conversation of one type starts with: the type's
 * settings default, then the project default for a built-in type, then the
 * type's own default. Built-in types ship a fixed model that need not be the
 * one the project chose.
 */
export async function resolveAgentTypeModelDefault(props: {
  root: string
  typeId: string
  builtIn: boolean
  typeModelId: string
  typeEffort: string
}): Promise<{ modelId: string; effort: string }> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  return typeModelDefault({ ...props, settings })
}

/** The model and effort each type's new conversations start with. */
export async function listAgentTypeStartDefaults(props: {
  root: string
  types: { id: string; builtIn: boolean; defaultModelId: string; defaultEffort: string }[]
}): Promise<{ startDefaults: Record<string, { modelId: string; effort: string }> }> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  return {
    startDefaults: Object.fromEntries(
      props.types.map((type) => [
        type.id,
        typeModelDefault({
          settings,
          typeId: type.id,
          builtIn: type.builtIn,
          typeModelId: type.defaultModelId,
          typeEffort: type.defaultEffort,
        }),
      ]),
    ),
  }
}

function typeModelDefault(props: {
  settings: AgentModelSettings
  typeId: string
  builtIn: boolean
  typeModelId: string
  typeEffort: string
}): { modelId: string; effort: string } {
  return agentTypeStartModel({
    settings: settingsView({ settings: props.settings }),
    type: {
      id: props.typeId,
      builtIn: props.builtIn,
      defaultModelId: props.typeModelId,
      defaultEffort: props.typeEffort,
    },
  }).start
}

/**
 * Set the model and effort a new conversation starts with for one agent type.
 * The type definition keeps its own defaults; this overrides them per machine.
 */
export async function setAgentTypeDefault(props: {
  root: string
  typeId: string
  modelId?: string
  effort?: string
}): Promise<AgentModelSettingsView> {
  const typeId = props.typeId.trim()
  if (!typeId) throw new Error('Choose an agent type.')
  const { settings } = await readAgentModelSettings({ root: props.root })
  const view = settingsView({ settings })
  const current = view.typeDefaults[typeId]
  const modelId = props.modelId ?? current?.modelId ?? view.defaultModelId
  const model = view.models.find(
    (candidate) => candidate.id === modelId && candidate.enabled,
  )
  if (!model) throw new Error('Choose an enabled model for this agent type.')
  const efforts = model.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  const requested = props.effort ?? current?.effort ?? model.defaultEffort ?? efforts[0]
  const effort = efforts.includes(requested)
    ? requested
    : model.defaultEffort && efforts.includes(model.defaultEffort)
      ? model.defaultEffort
      : efforts[0]
  const next = normalizeSettings({
    settings: {
      ...settings,
      typeDefaults: { ...settings.typeDefaults, [typeId]: { modelId, effort } },
    },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

/**
 * Saves the ordered models a conversation of one agent type moves to when its
 * model runs out of credits. An empty list stops the type using one.
 */
export async function setAgentTypeFallbacks(props: {
  root: string
  typeId: string
  fallbacks: AgentModelTypeDefault[]
}): Promise<AgentModelSettingsView> {
  const typeId = props.typeId.trim()
  if (!typeId) throw new Error('Choose an agent type.')
  const { settings } = await readAgentModelSettings({ root: props.root })
  const view = settingsView({ settings })
  for (const entry of props.fallbacks) {
    if (!view.models.some((model) => model.id === entry.modelId && model.enabled))
      throw new Error('Choose enabled models for the fallback list.')
  }
  if (
    new Set(props.fallbacks.map((entry) => entry.modelId)).size !== props.fallbacks.length
  )
    throw new Error('List each fallback model once.')
  const next = normalizeSettings({
    settings: {
      ...settings,
      typeFallbacks: { ...settings.typeFallbacks, [typeId]: props.fallbacks },
    },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function clearAgentTypeDefault(props: {
  root: string
  typeId: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const typeDefaults = { ...settings.typeDefaults }
  delete typeDefaults[props.typeId]
  const next = normalizeSettings({ settings: { ...settings, typeDefaults } })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setCommitMessageModel(props: {
  root: string
  id: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === props.id && candidate.enabled,
  )
  if (!model) throw new Error('Choose an enabled model for commit messages.')
  const next = normalizeSettings({
    settings: { ...settings, commitMessageModelId: props.id },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setCommitMessageEffort(props: {
  root: string
  effort: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === settings.commitMessageModelId,
  )
  const efforts = model?.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  if (!efforts.includes(props.effort))
    throw new Error(`The commit message model supports ${efforts.join(', ')} effort.`)
  const next = normalizeSettings({
    settings: { ...settings, commitMessageEffort: props.effort },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setGuideModel(props: {
  root: string
  id: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === props.id && candidate.enabled,
  )
  if (!model) throw new Error('Choose an enabled model to answer Agent Center questions.')
  const next = normalizeSettings({ settings: { ...settings, guideModelId: props.id } })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setGuideEffort(props: {
  root: string
  effort: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const current = normalizeSettings({ settings })
  const model = current.models.find((candidate) => candidate.id === current.guideModelId)
  const efforts = model?.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  if (!efforts.includes(props.effort))
    throw new Error(`The Ask Agent Center model supports ${efforts.join(', ')} effort.`)
  const next = normalizeSettings({ settings: { ...settings, guideEffort: props.effort } })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setDefaultAgentEffort(props: {
  root: string
  effort: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find(
    (candidate) => candidate.id === settings.defaultModelId,
  )
  const efforts = model?.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  if (!efforts.includes(props.effort))
    throw new Error(`The global default model supports ${efforts.join(', ')} effort.`)
  const next = normalizeSettings({
    settings: { ...settings, defaultEffort: props.effort },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

export async function setDefaultAgentModel(props: {
  root: string
  id: string
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const model = settings.models.find((candidate) => candidate.id === props.id)
  if (!model || !model.enabled) throw new Error('Choose an enabled model as the default.')
  const next = { ...settings, defaultModelId: props.id }
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}

/**
 * Use the project default model and effort everywhere a default is chosen: each
 * listed agent type, feature planning, and commit messages. One write, so the
 * settings never end up half applied.
 */
export async function applyDefaultModelEverywhere(props: {
  root: string
  typeIds: string[]
}): Promise<AgentModelSettingsView> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const view = settingsView({ settings })
  const model = view.models.find(
    (candidate) => candidate.id === view.defaultModelId && candidate.enabled,
  )
  if (!model) throw new Error('Choose an enabled project default model first.')
  const modelId = view.defaultModelId
  const effort = view.defaultEffort
  const next = normalizeSettings({
    settings: {
      ...settings,
      planningModelId: modelId,
      planningEffort: effort,
      commitMessageModelId: modelId,
      commitMessageEffort: effort,
      typeDefaults: {
        ...settings.typeDefaults,
        ...Object.fromEntries(
          props.typeIds.map((typeId) => [typeId, { modelId, effort }]),
        ),
      },
    },
  })
  await writeAgentModelSettings({ root: props.root, settings: next })
  return settingsView({ settings: next })
}
