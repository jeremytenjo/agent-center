import { type Ref } from 'react'
import * as PopoverPrimitive from '../../../../components/ui/popover'
import { ChevronDownIcon } from 'lucide-react'
import { ProviderLogo } from '../ProviderLogo/ProviderLogo'
import type { AgentModelSummary } from '../../../../schemas/agentModel.schema'
import { cn } from 'cn'
import { useModelPicker } from './useModelPicker/useModelPicker'
import {
  EffortPicker,
  ModelOption,
  ModelSearchField,
  ProviderRail,
  effortLabel,
} from './ModelSelectParts/ModelSelectParts'

type AgentModelSelectProps = {
  models: AgentModelSummary[]
  defaultModelId: string
  modelId: string | undefined
  providerDefaults?: Record<string, string>
  disabled?: boolean
  effort?: string
  triggerRef?: Ref<HTMLButtonElement>
  onEffortChange?: (effort: string) => void
  onChange: (modelId: string) => void
  className?: string
}

export function AgentModelSelect(props: AgentModelSelectProps) {
  const picker = useModelPicker(props)
  const { groups, selected, open, setOpen, setQuery, activeIndex, setActiveIndex } =
    picker
  const { searchRef, effortLevels, selectedEffort, listId, searching } = picker
  const { activeProvider, visibleModels, optionId, activeOptionId } = picker
  const { handleOpenChange, selectModel, chooseProvider, handleSearchKeyDown } = picker

  if (!selected) return null
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={handleOpenChange}>
      <PopoverPrimitive.Trigger asChild>
        <button
          ref={props.triggerRef}
          type='button'
          disabled={props.disabled}
          title={
            selected.ready
              ? `${selected.label} — ${effortLabel(selectedEffort)} effort`
              : `${selected.label} — needs setup`
          }
          className={cn(
            'inline-flex h-8 min-w-0 shrink-0 items-center gap-1 rounded-lg px-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
            props.className,
          )}
        >
          <ProviderLogo provider={selected.provider} className='size-3.5' />
          <span className='sr-only'>Model: </span>
          <span className='max-w-40 truncate'>{selected.label}</span>
          <span className='sr-only'>, </span>
          <span className='shrink-0 text-[11px] text-muted-foreground'>
            {effortLabel(selectedEffort)}
          </span>
          <span className='sr-only'> effort</span>
          <ChevronDownIcon aria-hidden='true' className='size-3 shrink-0 opacity-70' />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          side='top'
          align='end'
          sideOffset={8}
          collisionPadding={8}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            window.requestAnimationFrame(() => searchRef.current?.focus())
          }}
          className='z-50 w-[min(22.5rem,calc(100vw-2rem))] origin-(--radix-popover-content-transform-origin) overflow-hidden rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-xl ring-1 ring-foreground/10 outline-none'
        >
          <div className='flex max-h-[min(21rem,var(--radix-popover-content-available-height))] min-h-0'>
            {searching ? null : (
              <ProviderRail
                groups={groups}
                activeProvider={activeProvider}
                chooseProvider={chooseProvider}
              />
            )}
            <div className='flex min-w-0 flex-1 flex-col'>
              <ModelSearchField
                searchRef={searchRef}
                open={open}
                listId={listId}
                activeOptionId={activeOptionId}
                query={picker.query}
                onQueryChange={(next) => {
                  setQuery(next)
                  setActiveIndex(0)
                }}
                onKeyDown={handleSearchKeyDown}
                onClose={() => setOpen(false)}
              />
              <div
                id={listId}
                role='listbox'
                aria-label='Models'
                className='min-h-0 flex-1 overflow-y-auto p-1.5'
              >
                {visibleModels.length === 0 ? (
                  <p className='px-3 py-6 text-center text-xs text-muted-foreground'>
                    No models found.
                  </p>
                ) : (
                  visibleModels.map((model, index) => (
                    <ModelOption
                      key={model.id}
                      model={model}
                      optionId={optionId(model)}
                      isCurrent={model.id === selected.id}
                      isDefault={
                        props.providerDefaults?.[model.providerName] === model.id
                      }
                      isActive={index === activeIndex}
                      onActivate={() => setActiveIndex(index)}
                      onSelect={() => selectModel(model)}
                    />
                  ))
                )}
              </div>
            </div>
          </div>
          {props.onEffortChange ? (
            <EffortPicker
              listId={listId}
              effortLevels={effortLevels}
              selectedEffort={selectedEffort}
              disabled={props.disabled}
              onEffortChange={props.onEffortChange}
            />
          ) : null}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
