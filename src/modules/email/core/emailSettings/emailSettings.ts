import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { listAgentModelSettings } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import type { AgentModelSettingsView } from '../../../../schemas/agentModel.schema'
import {
  emailSettingsSchema,
  type EmailSettings,
  type EmailSettingsView,
  type UpdateEmailSettings,
} from '../../../../schemas/email.schema'

const FALLBACK_EFFORTS = ['low', 'medium', 'high']

const settingsFile = (props: { root: string }): string =>
  join(props.root, '.agent-center', 'email-settings.json')

/** The stored email settings; a missing or unreadable file means every default. */
export async function readEmailSettings(props: {
  root: string
}): Promise<{ settings: EmailSettings }> {
  try {
    const parsed = emailSettingsSchema.safeParse(
      JSON.parse(await readFile(settingsFile(props), 'utf8')),
    )
    if (parsed.success) return { settings: parsed.data }
  } catch {
    // Missing or unreadable settings start from the defaults.
  }
  return { settings: { schemaVersion: 1 } }
}

async function writeEmailSettings(props: {
  root: string
  settings: EmailSettings
}): Promise<void> {
  const file = settingsFile(props)
  await mkdir(join(props.root, '.agent-center'), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temp, `${JSON.stringify(props.settings, null, 2)}\n`, 'utf8')
  await rename(temp, file)
}

/**
 * The model and effort the email agent uses: the email settings' choice while
 * that model is enabled and supports the effort, otherwise the main default
 * model and effort from AI Providers.
 */
function resolveAgentSearch(props: {
  settings: EmailSettings
  models: AgentModelSettingsView
}): EmailSettingsView['agentSearch'] {
  const enabled = props.models.models.filter((model) => model.enabled)
  const chosen = enabled.find((model) => model.id === props.settings.agentSearchModelId)
  const usesDefault = !chosen
  const model = chosen ?? enabled.find((item) => item.id === props.models.defaultModelId)
  const modelId = model?.id ?? props.models.defaultModelId
  const efforts = model?.efforts?.length ? model.efforts : FALLBACK_EFFORTS
  const preferred = usesDefault
    ? props.models.defaultEffort
    : (props.settings.agentSearchEffort ?? model?.defaultEffort ?? '')
  const effort = efforts.includes(preferred)
    ? preferred
    : model?.defaultEffort && efforts.includes(model.defaultEffort)
      ? model.defaultEffort
      : efforts.includes('medium')
        ? 'medium'
        : efforts[0]!
  return { modelId, effort, efforts, usesDefault }
}

const choosableModels = (props: {
  models: AgentModelSettingsView
}): EmailSettingsView['models'] =>
  props.models.models
    .filter((model) => model.enabled)
    .map((model) => ({
      id: model.id,
      label: model.label,
      providerName: model.providerName,
    }))

/** The email settings with the models they may choose, as the settings page shows them. */
export async function getEmailSettings(props: {
  root: string
}): Promise<EmailSettingsView> {
  const [{ settings }, models] = await Promise.all([
    readEmailSettings(props),
    listAgentModelSettings(props),
  ])
  return {
    undoSendSeconds: settings.undoSendSeconds ?? 10,
    agentSearch: resolveAgentSearch({ settings, models }),
    models: choosableModels({ models }),
  }
}

/**
 * Saves a model or effort for the email agent. Choosing a model keeps the
 * effort only when the new model supports it; `null` returns to the default.
 */
export async function updateEmailSettings(props: {
  root: string
  input: UpdateEmailSettings
}): Promise<EmailSettingsView> {
  const [{ settings }, models] = await Promise.all([
    readEmailSettings(props),
    listAgentModelSettings(props),
  ])
  const next: EmailSettings = { ...settings }
  if (props.input.undoSendSeconds !== undefined)
    next.undoSendSeconds = props.input.undoSendSeconds
  const modelId = props.input.agentSearchModelId
  if (modelId === null) {
    delete next.agentSearchModelId
    delete next.agentSearchEffort
  } else if (modelId !== undefined) {
    const model = models.models.find((item) => item.id === modelId && item.enabled)
    if (!model)
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'Choose an enabled model for the email agent.',
      })
    next.agentSearchModelId = modelId
    const efforts = model.efforts?.length ? model.efforts : FALLBACK_EFFORTS
    if (next.agentSearchEffort && !efforts.includes(next.agentSearchEffort))
      delete next.agentSearchEffort
  }
  const effort = props.input.agentSearchEffort
  if (effort === null) delete next.agentSearchEffort
  else if (effort !== undefined) {
    const current = resolveAgentSearch({ settings: next, models })
    if (!current.efforts.includes(effort))
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: `The email agent's model supports ${current.efforts.join(', ')} effort.`,
      })
    // An effort on the default model pins that model, so the choice sticks.
    next.agentSearchModelId = current.modelId
    next.agentSearchEffort = effort
  }
  await writeEmailSettings({
    root: props.root,
    settings: emailSettingsSchema.parse(next),
  })
  return {
    undoSendSeconds: next.undoSendSeconds ?? 10,
    agentSearch: resolveAgentSearch({ settings: next, models }),
    models: choosableModels({ models }),
  }
}

/** The model and effort the email agent searches with right now. */
export async function resolveEmailAgentModel(props: {
  root: string
}): Promise<{ modelId: string; effort: string }> {
  const { agentSearch } = await getEmailSettings(props)
  return { modelId: agentSearch.modelId, effort: agentSearch.effort }
}
