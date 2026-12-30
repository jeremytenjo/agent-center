import { useState } from 'react'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '../../../../components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '../../../../components/ui/command'
import * as Popover from '../../../../components/ui/popover'
import type { AgentModelSummary } from '../../../../schemas/agentModel.schema'

/**
 * A model picker with a filter field: type part of a model or provider name to
 * narrow a long list. Shows each model's provider beside its name.
 */
export function ModelCombobox(props: {
  models: AgentModelSummary[]
  value: string
  onChange: (modelId: string) => void
  ariaLabel: string
  id?: string
  disabled?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const selected = props.models.find((model) => model.id === props.value)
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button
          id={props.id}
          type='button'
          variant='outline'
          size='sm'
          role='combobox'
          aria-expanded={open}
          aria-label={props.ariaLabel}
          disabled={props.disabled}
          className={cn('justify-between bg-background/60 font-normal', props.className)}
        >
          <span className='flex min-w-0 items-baseline gap-2'>
            <span className='truncate'>{selected?.label ?? props.value}</span>
            {selected ? (
              <span className='truncate text-xs text-foreground/65'>
                {selected.providerName}
              </span>
            ) : null}
          </span>
          <ChevronDownIcon aria-hidden='true' className='size-4 shrink-0 opacity-50' />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align='start'
          sideOffset={4}
          collisionPadding={8}
          className='z-50 w-72 overflow-hidden rounded-lg border border-border bg-popover p-0 text-popover-foreground shadow-md'
        >
          <Command>
            <CommandInput placeholder='Filter models…' aria-label='Filter models' />
            <CommandList>
              <CommandEmpty>No models match.</CommandEmpty>
              {props.models.map((model) => (
                <CommandItem
                  key={model.id}
                  value={`${model.label} ${model.providerName} ${model.id}`}
                  onSelect={() => {
                    setOpen(false)
                    if (model.id !== props.value) props.onChange(model.id)
                  }}
                >
                  <span className='truncate'>{model.label}</span>
                  <span className='truncate text-xs text-foreground/65'>
                    {model.providerName}
                  </span>
                  <CheckIcon
                    aria-hidden='true'
                    className={cn(
                      'ml-auto size-4',
                      model.id === props.value ? 'opacity-100' : 'opacity-0',
                    )}
                  />
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
