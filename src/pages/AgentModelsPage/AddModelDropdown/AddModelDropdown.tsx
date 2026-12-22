import { useState } from 'react'
import { ArrowLeftIcon, Loader2Icon, PlusIcon, SearchIcon } from 'lucide-react'
import { Popover as PopoverPrimitive } from 'radix-ui'
import { Input } from '../../../components/ui/input'
import { ProviderLogo } from '@agent-center/modules/providers/ui/ProviderLogo/ProviderLogo'
import { handleSearchNavigation } from '@agent-center/utils/navigation/searchNavigation/searchNavigation'
import type { AgentModelSummary } from '../../../schemas/agentModel.schema'
import { type DiscoveredModel, type ModelGroup } from '../agentModelsForm'

export function AddModelDropdown(props: {
  groups: ModelGroup[]
  available: Record<string, DiscoveredModel[]>
  errors: Record<string, string>
  configuredModels: AgentModelSummary[]
  importingKey: string | null
  onAdd: (providerName: string, model: DiscoveredModel) => void
  onCustom?: () => void
  onBack?: () => void
  title?: string
  showCustom?: boolean
}) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const grouped = props.groups.map((group) => ({
    group,
    available: (props.available[group.label] ?? [])
      .filter(
        (model) =>
          !props.configuredModels.some(
            (configured) =>
              configured.providerName === group.label &&
              (configured.model === model.id || configured.id === model.id),
          ),
      )
      .filter(
        (model) =>
          !needle ||
          [model.id, model.name, model.description ?? '']
            .join(' ')
            .toLowerCase()
            .includes(needle),
      ),
  }))
  const total = grouped.reduce((sum, entry) => sum + entry.available.length, 0)
  return (
    <div
      onKeyDown={handleSearchNavigation}
      className='flex max-h-[min(26rem,var(--radix-popover-content-available-height))] w-80 flex-col overflow-hidden'
    >
      <div className='flex items-center gap-1 px-2 py-2'>
        {props.onBack ? (
          <button
            type='button'
            aria-label='Back to providers'
            onClick={props.onBack}
            className='rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
          >
            <ArrowLeftIcon className='size-3.5' />
          </button>
        ) : null}
        <p className='text-xs font-medium text-muted-foreground'>
          {props.title ?? 'Add from a provider'}
        </p>
      </div>
      <div className='px-2 pb-2'>
        <div className='relative'>
          <SearchIcon
            aria-hidden='true'
            className='pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground'
          />
          <Input
            data-search-input
            type='search'
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder='Search models'
            aria-label='Search models'
            className='h-8 bg-muted/40 pl-7 text-xs'
            autoFocus
          />
        </div>
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto px-1'>
        {needle && total === 0 ? (
          <p className='px-2 py-6 text-center text-xs text-muted-foreground'>
            No models match “{query.trim()}”.
          </p>
        ) : null}
        {grouped.map(({ group, available }) => {
          if (needle && available.length === 0) return null
          return (
            <div key={group.label} className='pb-1'>
              <div className='flex items-center gap-1.5 px-2 py-1.5'>
                <ProviderLogo
                  provider={group.provider}
                  className='size-3.5 text-muted-foreground'
                />
                <span className='text-xs font-medium'>{group.label}</span>
                {available.length > 0 ? (
                  <span className='ml-auto text-[11px] text-muted-foreground'>
                    {available.length} available
                  </span>
                ) : null}
              </div>
              {available.length > 0 ? (
                available.map((model) => {
                  const importing = props.importingKey === `${group.label}:${model.id}`
                  return (
                    <PopoverPrimitive.Close asChild key={model.id}>
                      <button
                        data-search-result
                        type='button'
                        onClick={() => props.onAdd(group.label, model)}
                        disabled={Boolean(props.importingKey)}
                        className='flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50'
                      >
                        <span className='flex min-w-0 flex-1 flex-col'>
                          <span className='truncate text-xs font-medium'>
                            {model.name}
                          </span>
                          {model.description ? (
                            <span className='truncate text-[11px] text-muted-foreground'>
                              {model.description}
                            </span>
                          ) : null}
                        </span>
                        {importing ? (
                          <Loader2Icon
                            aria-hidden='true'
                            className='size-3.5 shrink-0 animate-spin text-muted-foreground'
                          />
                        ) : (
                          <PlusIcon
                            aria-hidden='true'
                            className='size-3.5 shrink-0 text-muted-foreground'
                          />
                        )}
                      </button>
                    </PopoverPrimitive.Close>
                  )
                })
              ) : (
                <p className='px-2 pb-1.5 text-[11px] text-muted-foreground'>
                  {props.errors[group.label] ?? 'All offered models are added.'}
                </p>
              )}
            </div>
          )
        })}
      </div>
      {props.showCustom === false || !props.onCustom ? null : (
        <div className='border-t border-border p-1'>
          <PopoverPrimitive.Close asChild>
            <button
              type='button'
              onClick={props.onCustom}
              className='flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted'
            >
              <PlusIcon aria-hidden='true' className='size-3.5 text-muted-foreground' />
              <span className='flex flex-col'>
                <span className='font-medium'>Custom model…</span>
                <span className='text-[11px] text-muted-foreground'>
                  Configure a model manually for this provider
                </span>
              </span>
            </button>
          </PopoverPrimitive.Close>
        </div>
      )}
    </div>
  )
}
