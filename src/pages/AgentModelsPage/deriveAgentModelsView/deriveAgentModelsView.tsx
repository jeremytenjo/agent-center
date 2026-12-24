import type { AgentModelSettingsView } from '../../../schemas/agentModel.schema'
import type { AgentModelsModel } from '../useAgentModelsModel/useAgentModelsModel'
import { PlusIcon } from 'lucide-react'
import * as PopoverPrimitive from '../../../components/ui/popover'
import { Button } from '../../../components/ui/button'
import { groupAgentModels } from '../../../modules/providers/core/agentModels/agentModels'
import { agentTypeStartModel } from '../../../modules/providers/core/agentTypeStartModel/agentTypeStartModel'
import { type ModelGroup, type Provider } from '../agentModelsForm'
import { AddProviderDropdown } from '../AddProviderDropdown/AddProviderDropdown'

/** A default's model, the efforts it offers and the saved effort it supports. */
function effortChoice(props: {
  settings: AgentModelSettingsView
  modelId: string
  effort: string
}) {
  const model = props.settings.models.find((entry) => entry.id === props.modelId)
  const efforts = model?.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  const effort = efforts.includes(props.effort)
    ? props.effort
    : (model?.defaultEffort ?? efforts[0])
  return { model, efforts, effort }
}

export function deriveAgentModelsView(
  model: AgentModelsModel & { settings: AgentModelSettingsView },
) {
  const {
    settings,
    availableModels,
    scopedTypes,
    availableErrors,
    setConnectProvider,
    importingModelKey,
    importModel,
  } = model
  const groups = groupAgentModels({
    models: settings.models,
    providerDefaults: settings.providerDefaults,
  })
  const providerGroups = (() => {
    const byLabel = new Map(groups.map((group) => [group.label, group]))
    for (const label of Object.keys(availableModels)) {
      if (byLabel.has(label)) continue
      const provider: Provider = /deepseek/i.test(label)
        ? 'deepseek'
        : /openai/i.test(label)
          ? 'openai'
          : /claude|anthropic/i.test(label)
            ? 'anthropic'
            : label === 'Antigravity'
              ? 'google'
              : 'custom'
      byLabel.set(label, { provider, label, models: [] })
    }
    for (const [label, provider] of [
      ['OpenAI', 'openai'],
      ['Claude', 'anthropic'],
      ['DeepSeek', 'deepseek'],
      ['Antigravity', 'google'],
    ] as const) {
      if (!byLabel.has(label)) byLabel.set(label, { provider, label, models: [] })
    }
    const all = [...byLabel.values()]
    const rank = (group: ModelGroup): number =>
      group.label === 'OpenAI'
        ? 0
        : group.label === 'Claude'
          ? 1
          : group.label === 'DeepSeek'
            ? 2
            : 3
    return all.sort((left, right) => rank(left) - rank(right))
  })()
  const {
    model: globalDefaultModel,
    efforts: globalEfforts,
    effort: globalEffort,
  } = effortChoice({
    settings,
    modelId: settings.defaultModelId,
    effort: settings.defaultEffort,
  })
  const {
    model: planningModel,
    efforts: planningEfforts,
    effort: planningEffort,
  } = effortChoice({
    settings,
    modelId: settings.planningModelId,
    effort: settings.planningEffort,
  })
  // Whether every other default already matches the project default.
  const defaultUsedEverywhere =
    settings.planningModelId === settings.defaultModelId &&
    settings.planningEffort === globalEffort &&
    settings.commitMessageModelId === settings.defaultModelId &&
    settings.commitMessageEffort === globalEffort &&
    scopedTypes
      .filter((type) => !type.archivedAt)
      .every((type) => {
        const { start } = agentTypeStartModel({ settings, type })
        return start.modelId === settings.defaultModelId && start.effort === globalEffort
      })
  const {
    model: commitModel,
    efforts: commitEfforts,
    effort: commitEffort,
  } = effortChoice({
    settings,
    modelId: settings.commitMessageModelId,
    effort: settings.commitMessageEffort,
  })
  const { efforts: guideEfforts, effort: guideEffort } = effortChoice({
    settings,
    modelId: settings.guideModelId,
    effort: settings.guideEffort,
  })
  const addProviderControl = (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <Button>
          <PlusIcon data-icon='inline-start' />
          Add provider
        </Button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align='end'
          sideOffset={6}
          className='z-50 rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-xl ring-1 ring-foreground/10 outline-none'
        >
          <AddProviderDropdown
            groups={providerGroups}
            available={availableModels}
            errors={availableErrors}
            configuredModels={settings.models}
            configuredProviders={settings.configuredProviders}
            onConnect={setConnectProvider}
            importingKey={importingModelKey}
            onAdd={(providerName, model) =>
              void importModel({
                providerName,
                modelId: model.id,
                label: model.name,
                description: model.description,
                efforts: model.efforts,
                defaultEffort: model.defaultEffort,
                makeDefault: false,
              })
            }
          />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
  return {
    ...model,
    groups,
    providerGroups,
    globalDefaultModel,
    globalEfforts,
    globalEffort,
    planningModel,
    planningEfforts,
    planningEffort,
    defaultUsedEverywhere,
    commitModel,
    commitEfforts,
    commitEffort,
    guideEfforts,
    guideEffort,
    addProviderControl,
  }
}

export type AgentModelsView = ReturnType<typeof deriveAgentModelsView>
