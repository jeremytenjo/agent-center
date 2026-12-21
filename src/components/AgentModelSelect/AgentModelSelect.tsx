import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Ref } from 'react'
import { Popover as PopoverPrimitive } from 'radix-ui'
import {
  CheckIcon,
  ChevronDownIcon,
  SearchIcon,
  SettingsIcon,
  StarIcon,
} from 'lucide-react'

import { ProviderLogo } from '../ProviderLogo/ProviderLogo'
import type { AgentModelSummary } from '../../schemas/agentModel.schema'
import { groupAgentModels, resolveAgentModel } from '../../lib/agentModels'
import { cn } from '../../lib/utils'
import { withAgentCenterParams } from '../../lib/agentFeatureUrl'

const effortLabel = (value: string): string =>
  value === 'xhigh'
    ? 'XHigh'
    : value === 'minimal'
      ? 'Minimal'
      : value.charAt(0).toUpperCase() + value.slice(1)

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
  const enabled = useMemo(
    () => props.models.filter((model) => model.enabled),
    [props.models],
  )
  const groups = useMemo(
    () => groupAgentModels({ models: enabled, providerDefaults: props.providerDefaults }),
    [enabled, props.providerDefaults],
  )
  const selected = resolveAgentModel({
    models: enabled,
    defaultModelId: props.defaultModelId,
    id: props.modelId,
  })
  const selectedGroup =
    groups.find((group) => group.label === selected?.providerName) ?? groups[0]
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [provider, setProvider] = useState(selectedGroup?.label ?? '')
  const [activeIndex, setActiveIndex] = useState(0)
  const searchRef = useRef<HTMLInputElement>(null)
  const effortRefs = useRef<Array<HTMLButtonElement | null>>([])
  const effortLevels = selected?.efforts?.length
    ? selected.efforts
    : ['low', 'medium', 'high']
  const selectedEffort =
    props.effort && effortLevels.includes(props.effort)
      ? props.effort
      : selected?.defaultEffort && effortLevels.includes(selected.defaultEffort)
        ? selected.defaultEffort
        : effortLevels[0]
  const effortIndex = Math.max(0, effortLevels.indexOf(selectedEffort))
  const [effortIndicator, setEffortIndicator] = useState<{
    left: number
    width: number
  } | null>(null)
  const listId = useId()

  const searching = query.trim().length > 0
  const activeProvider =
    groups.find((group) => group.label === provider) ?? selectedGroup ?? groups[0]
  const visibleModels = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const pool = needle
      ? groups.flatMap((group) => group.models)
      : (activeProvider?.models ?? [])
    if (!needle) return pool
    return pool.filter((model) =>
      [model.label, model.shortName, model.providerName, model.model]
        .join(' ')
        .toLowerCase()
        .includes(needle),
    )
  }, [activeProvider, groups, query])
  const activeModel = visibleModels[Math.min(activeIndex, visibleModels.length - 1)]
  const optionId = (model: AgentModelSummary): string => `${listId}-${model.id}`
  const activeOptionId = activeModel ? optionId(activeModel) : null

  useEffect(() => {
    if (!open || !activeOptionId) return
    document.getElementById(activeOptionId)?.scrollIntoView({ block: 'nearest' })
  }, [activeOptionId, open])

  useEffect(() => {
    if (!open) return
    const frame = window.requestAnimationFrame(() => {
      const button = effortRefs.current[effortIndex]
      if (button)
        setEffortIndicator({ left: button.offsetLeft, width: button.offsetWidth })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [effortIndex, open, props.effort])

  if (!selected) return null

  const prepareOpen = (): void => {
    const group =
      groups.find((candidate) => candidate.label === selected.providerName) ?? groups[0]
    const initial = group?.models ?? []
    setQuery('')
    setProvider(group?.label ?? '')
    setActiveIndex(
      Math.max(
        0,
        initial.findIndex((model) => model.id === selected.id),
      ),
    )
  }
  const handleOpenChange = (next: boolean): void => {
    if (props.disabled) {
      setOpen(false)
      return
    }
    setOpen(next)
    if (next) prepareOpen()
  }
  const selectModel = (model: AgentModelSummary): void => {
    setOpen(false)
    props.onChange(model.id)
  }
  const chooseProvider = (label: string): void => {
    setProvider(label)
    setQuery('')
    setActiveIndex(0)
    window.requestAnimationFrame(() => searchRef.current?.focus())
  }
  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      event.stopPropagation()
      setActiveIndex((current) =>
        visibleModels.length
          ? (Math.min(current, visibleModels.length - 1) + 1) % visibleModels.length
          : 0,
      )
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      setActiveIndex((current) =>
        visibleModels.length
          ? (Math.min(current, visibleModels.length - 1) - 1 + visibleModels.length) %
            visibleModels.length
          : 0,
      )
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      if (activeModel) selectModel(activeModel)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
  }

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
          className='z-50 w-[min(22.5rem,calc(100vw-2rem))] origin-(--radix-popover-content-transform-origin) overflow-hidden rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-xl ring-1 ring-foreground/10 outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95'
        >
          <div className='flex max-h-[min(21rem,var(--radix-popover-content-available-height))] min-h-0'>
            {searching ? null : (
              <div
                role='toolbar'
                aria-label='Providers'
                aria-orientation='vertical'
                className='flex w-11 shrink-0 flex-col gap-1 border-r border-border/70 bg-muted/30 p-1'
              >
                {groups.map((group) => {
                  const isActive = activeProvider?.label === group.label
                  return (
                    <button
                      key={group.label}
                      type='button'
                      aria-label={group.label}
                      aria-pressed={isActive}
                      title={group.label}
                      onClick={() => chooseProvider(group.label)}
                      className={cn(
                        'relative flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:bg-foreground/10 focus-visible:text-foreground focus-visible:outline-none',
                        isActive && 'bg-background text-foreground shadow-sm',
                      )}
                    >
                      <ProviderLogo provider={group.provider} className='size-4' />
                      {isActive ? (
                        <span
                          aria-hidden='true'
                          className='absolute right-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-primary'
                        />
                      ) : null}
                    </button>
                  )
                })}
              </div>
            )}
            <div className='flex min-w-0 flex-1 flex-col'>
              <div className='flex h-10 shrink-0 items-center gap-2 border-b border-border/70 px-3'>
                <SearchIcon
                  aria-hidden='true'
                  className='size-3.5 shrink-0 text-muted-foreground'
                />
                <input
                  ref={searchRef}
                  role='combobox'
                  aria-expanded={open}
                  aria-controls={listId}
                  aria-activedescendant={activeOptionId ?? undefined}
                  aria-autocomplete='list'
                  aria-label='Search models'
                  autoComplete='off'
                  spellCheck={false}
                  placeholder='Search models…'
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value)
                    setActiveIndex(0)
                  }}
                  onKeyDown={handleSearchKeyDown}
                  onPaste={(event) => event.stopPropagation()}
                  className='min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground'
                />
                <a
                  href={withAgentCenterParams('#/agent-center/settings/general')}
                  onClick={() => setOpen(false)}
                  aria-label='AI provider settings'
                  title='AI provider settings'
                  className='flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:bg-foreground/10 focus-visible:text-foreground focus-visible:outline-none'
                >
                  <SettingsIcon aria-hidden='true' className='size-3.5' />
                </a>
              </div>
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
                  visibleModels.map((model, index) => {
                    const isCurrent = model.id === selected.id
                    const isDefault =
                      props.providerDefaults?.[model.providerName] === model.id
                    const isActive = index === activeIndex
                    return (
                      <button
                        key={model.id}
                        id={optionId(model)}
                        type='button'
                        role='option'
                        aria-selected={isCurrent}
                        tabIndex={-1}
                        title={model.label}
                        onMouseEnter={() => setActiveIndex(index)}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => selectModel(model)}
                        onFocus={() => setActiveIndex(index)}
                        className={cn(
                          'group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm outline-none transition-colors',
                          isActive
                            ? 'bg-muted text-foreground'
                            : 'text-foreground/90 hover:bg-muted/60',
                        )}
                      >
                        <ProviderLogo
                          provider={model.provider}
                          className='size-4 text-muted-foreground'
                        />
                        <span className='min-w-0 flex-1 truncate'>
                          {model.label}
                          <span className='sr-only'>, {model.providerName}</span>
                        </span>
                        {isDefault ? (
                          <StarIcon
                            aria-label={`Default for ${model.providerName}`}
                            className='size-3 shrink-0 fill-current text-warning'
                          />
                        ) : null}
                        {isCurrent ? (
                          <CheckIcon aria-hidden='true' className='size-3.5 shrink-0' />
                        ) : null}
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          </div>
          {props.onEffortChange ? (
            <div className='flex items-center justify-between gap-2 border-t border-border/70 px-3 py-2'>
              <span className='text-xs text-muted-foreground'>Effort</span>
              <div
                role='group'
                aria-label='Reasoning effort'
                className='relative flex items-center gap-0.5 rounded-md bg-muted/60 p-0.5'
              >
                {effortIndicator ? (
                  <span
                    aria-hidden='true'
                    className='absolute top-0.5 bottom-0.5 rounded-lg bg-background shadow-sm transition-[left,width] duration-200 ease-out'
                    style={{ left: effortIndicator.left, width: effortIndicator.width }}
                  />
                ) : null}
                {effortLevels.map((level, index) => {
                  const active = selectedEffort === level
                  const label = effortLabel(level)
                  return (
                    <button
                      key={level}
                      ref={(element) => {
                        effortRefs.current[index] = element
                      }}
                      type='button'
                      aria-pressed={active}
                      disabled={props.disabled}
                      onClick={() => props.onEffortChange?.(level)}
                      className={cn(
                        'relative z-10 rounded-lg px-1.5 py-0.5 text-xs transition-colors disabled:opacity-50',
                        active
                          ? 'text-foreground'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
