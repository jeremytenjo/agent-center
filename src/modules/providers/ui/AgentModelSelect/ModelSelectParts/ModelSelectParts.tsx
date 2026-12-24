import type { KeyboardEvent, Ref } from 'react'
import { LayoutGroup, MotionConfig, motion } from 'motion/react'
import { CheckIcon, SearchIcon, SettingsIcon, StarIcon } from 'lucide-react'
import { ProviderLogo } from '../../ProviderLogo/ProviderLogo'
import type { AgentModelSummary } from '../../../../../schemas/agentModel.schema'
import type { groupAgentModels } from '../../../core/agentModels/agentModels'
import { cn } from 'cn'
import { withAgentCenterParams } from '../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'

export const effortLabel = (value: string): string =>
  value === 'xhigh'
    ? 'XHigh'
    : value === 'minimal'
      ? 'Minimal'
      : value.charAt(0).toUpperCase() + value.slice(1)

type ModelGroup = ReturnType<typeof groupAgentModels>[number]

export function ProviderRail(props: {
  groups: ModelGroup[]
  activeProvider: ModelGroup | undefined
  chooseProvider: (label: string) => void
}) {
  const { groups, activeProvider, chooseProvider } = props
  return (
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
  )
}

export function ModelSearchField(props: {
  searchRef: Ref<HTMLInputElement>
  open: boolean
  listId: string
  activeOptionId: string | null
  query: string
  onQueryChange: (query: string) => void
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  onClose: () => void
}) {
  const { searchRef, open, listId, activeOptionId, query } = props
  return (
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
        onChange={(event) => props.onQueryChange(event.target.value)}
        onKeyDown={props.onKeyDown}
        onPaste={(event) => event.stopPropagation()}
        className='min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground'
      />
      <a
        href={withAgentCenterParams('#/agent-center/settings/general')}
        onClick={props.onClose}
        aria-label='AI provider settings'
        title='AI provider settings'
        className='flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:bg-foreground/10 focus-visible:text-foreground focus-visible:outline-none'
      >
        <SettingsIcon aria-hidden='true' className='size-3.5' />
      </a>
    </div>
  )
}

export function ModelOption(props: {
  model: AgentModelSummary
  optionId: string
  isCurrent: boolean
  isDefault: boolean
  isActive: boolean
  onActivate: () => void
  onSelect: () => void
}) {
  const { model, isCurrent, isDefault, isActive } = props
  return (
    <button
      key={model.id}
      id={props.optionId}
      type='button'
      role='option'
      aria-selected={isCurrent}
      tabIndex={-1}
      title={model.label}
      onMouseEnter={props.onActivate}
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.onSelect}
      onFocus={props.onActivate}
      className={cn(
        'group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm outline-none transition-colors',
        isActive ? 'bg-muted text-foreground' : 'text-foreground/90 hover:bg-muted/60',
      )}
    >
      <ProviderLogo provider={model.provider} className='size-4 text-muted-foreground' />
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
      {isCurrent ? <CheckIcon aria-hidden='true' className='size-3.5 shrink-0' /> : null}
    </button>
  )
}

export function EffortPicker(props: {
  listId: string
  effortLevels: string[]
  selectedEffort: string
  disabled?: boolean
  onEffortChange: (effort: string) => void
}) {
  const { listId, effortLevels, selectedEffort } = props
  return (
    <div className='flex items-center justify-between gap-2 border-t border-border/70 px-3 py-2'>
      <span className='text-xs text-muted-foreground'>Effort</span>
      <div
        role='group'
        aria-label='Reasoning effort'
        className='relative flex items-center gap-0.5 rounded-md bg-muted/60 p-0.5'
      >
        <MotionConfig reducedMotion='user'>
          <LayoutGroup id={listId}>
            {effortLevels.map((level) => {
              const active = selectedEffort === level
              const label = effortLabel(level)
              return (
                <button
                  key={level}
                  type='button'
                  aria-pressed={active}
                  disabled={props.disabled}
                  onClick={() => props.onEffortChange(level)}
                  className={cn(
                    'relative z-10 rounded-lg px-1.5 py-0.5 text-xs transition-colors disabled:opacity-50',
                    active
                      ? 'text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {active ? (
                    <motion.span
                      layoutId='effort-indicator'
                      initial={false}
                      transition={{ duration: 0.2, ease: 'easeOut' }}
                      aria-hidden='true'
                      className='absolute inset-0 rounded-lg bg-background shadow-sm'
                    />
                  ) : null}
                  <span className='relative'>{label}</span>
                </button>
              )
            })}
          </LayoutGroup>
        </MotionConfig>
      </div>
    </div>
  )
}
