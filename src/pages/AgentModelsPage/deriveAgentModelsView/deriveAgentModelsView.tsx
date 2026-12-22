import type { AgentModelSettingsView } from '../../../schemas/agentModel.schema'
import type { AgentModelsModel } from '../useAgentModelsModel/useAgentModelsModel'
import { PlusIcon } from 'lucide-react'
import * as PopoverPrimitive from '../../../components/ui/popover'
import { Button } from '../../../components/ui/button'
import { groupAgentModels } from '@agent-center/modules/providers/core/agentModels/agentModels'
import { agentTypeStartModel } from '@agent-center/modules/providers/core/agentTypeStartModel/agentTypeStartModel'
import { type ModelGroup, type Provider } from '../agentModelsForm'
import { AddProviderDropdown } from '../AddProviderDropdown/AddProviderDropdown'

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
  const globalDefaultModel = settings.models.find(
    (model) => model.id === settings.defaultModelId,
  )
  const globalEfforts = globalDefaultModel?.efforts?.length
    ? globalDefaultModel.efforts
    : ['low', 'medium', 'high']
  const globalEffort = globalEfforts.includes(settings.defaultEffort)
    ? settings.defaultEffort
    : (globalDefaultModel?.defaultEffort ?? globalEfforts[0])
  const planningModel = settings.models.find(
    (model) => model.id === settings.planningModelId,
  )
  const planningEfforts = planningModel?.efforts?.length
    ? planningModel.efforts
    : ['low', 'medium', 'high']
  const planningEffort = planningEfforts.includes(settings.planningEffort)
    ? settings.planningEffort
    : (planningModel?.defaultEffort ?? planningEfforts[0])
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
  const commitModel = settings.models.find(
    (model) => model.id === settings.commitMessageModelId,
  )
  const commitEfforts = commitModel?.efforts?.length
    ? commitModel.efforts
    : ['low', 'medium', 'high']
  const commitEffort = commitEfforts.includes(settings.commitMessageEffort)
    ? settings.commitMessageEffort
    : (commitModel?.defaultEffort ?? commitEfforts[0])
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
    addProviderControl,
  }
}

export type AgentModelsView = ReturnType<typeof deriveAgentModelsView>
