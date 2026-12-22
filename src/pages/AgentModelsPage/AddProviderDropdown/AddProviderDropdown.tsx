import { useState } from 'react'
import { ChevronRightIcon } from 'lucide-react'
import { Popover as PopoverPrimitive } from 'radix-ui'
import { ProviderLogo } from '@agent-center/modules/providers/ui/ProviderLogo/ProviderLogo'
import type { SetupProviderChoice } from '@agent-center/modules/projectSetup/ui/ProjectSetup/SetupProviderConnect/SetupProviderConnect'
import type { AgentModelSummary } from '../../../schemas/agentModel.schema'
import { type DiscoveredModel, type ModelGroup } from '../agentModelsForm'
import { AddModelDropdown } from '../AddModelDropdown/AddModelDropdown'

export function AddProviderDropdown(props: {
  groups: ModelGroup[]
  available: Record<string, DiscoveredModel[]>
  errors: Record<string, string>
  configuredModels: AgentModelSummary[]
  configuredProviders: string[]
  importingKey: string | null
  onAdd: (providerName: string, model: DiscoveredModel) => void
  onConnect: (provider: SetupProviderChoice) => void
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const group = selected
    ? props.groups.find((candidate) => candidate.label === selected)
    : undefined
  if (group)
    return (
      <AddModelDropdown
        groups={[group]}
        available={props.available}
        errors={props.errors}
        configuredModels={props.configuredModels}
        importingKey={props.importingKey}
        onAdd={props.onAdd}
        onBack={() => setSelected(null)}
        title='Add a model'
        showCustom={false}
      />
    )
  const availableCount = (label: string): number =>
    (props.available[label] ?? []).filter(
      (model) =>
        !props.configuredModels.some(
          (configured) =>
            configured.providerName === label &&
            (configured.model === model.id || configured.id === model.id),
        ),
    ).length
  return (
    <div className='flex max-h-[min(26rem,var(--radix-popover-content-available-height))] w-72 flex-col overflow-hidden'>
      <p className='px-3 py-2 text-xs font-medium text-muted-foreground'>Providers</p>
      <div className='min-h-0 flex-1 overflow-y-auto px-1'>
        {props.groups.map((candidate) => {
          // A provider that is not set up has no account or key yet, so its
          // discovered models and lookup errors do not apply to this project.
          const connectChoice: SetupProviderChoice | null =
            props.configuredProviders.includes(candidate.label)
              ? null
              : candidate.provider === 'openai'
                ? 'openai'
                : candidate.provider === 'anthropic'
                  ? 'claude'
                  : candidate.provider === 'deepseek'
                    ? 'deepseek'
                    : candidate.provider === 'google'
                      ? 'antigravity'
                      : null
          if (connectChoice)
            return (
              <PopoverPrimitive.Close asChild key={candidate.label}>
                <button
                  type='button'
                  onClick={() => props.onConnect(connectChoice)}
                  className='flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted'
                >
                  <ProviderLogo
                    provider={candidate.provider}
                    className='size-4 shrink-0 text-muted-foreground'
                  />
                  <span className='flex min-w-0 flex-1 flex-col'>
                    <span className='text-sm font-medium'>{candidate.label}</span>
                    <span className='text-[11px] text-muted-foreground'>
                      {connectChoice !== 'deepseek'
                        ? 'Not set up · Sign in to connect'
                        : 'Not set up · Add an API key to connect'}
                    </span>
                  </span>
                  <ChevronRightIcon
                    aria-hidden='true'
                    className='size-3.5 shrink-0 text-muted-foreground'
                  />
                </button>
              </PopoverPrimitive.Close>
            )
          const count = availableCount(candidate.label)
          return (
            <button
              key={candidate.label}
              type='button'
              onClick={() => setSelected(candidate.label)}
              className='flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted'
            >
              <ProviderLogo
                provider={candidate.provider}
                className='size-4 shrink-0 text-muted-foreground'
              />
              <span className='flex min-w-0 flex-1 flex-col'>
                <span className='text-sm font-medium'>{candidate.label}</span>
                <span className='text-[11px] text-muted-foreground'>
                  {props.errors[candidate.label] ?? `${count} available`}
                </span>
              </span>
              <ChevronRightIcon
                aria-hidden='true'
                className='size-3.5 shrink-0 text-muted-foreground'
              />
            </button>
          )
        })}
      </div>
    </div>
  )
}
