import { ListFilter } from 'lucide-react'

import { GlassButton } from '../../../../../vendor/liquid-glass'
import type { AgentTypeFilterOption } from '../../../../lib/sidebarConversations'

/**
 * The header's agent type filter, left of New conversation. A native select
 * sits over the glass button, so a tap opens the phone's own picker.
 */
export function PhoneAgentTypeFilter(props: {
  options: AgentTypeFilterOption[]
  active: AgentTypeFilterOption | null
  onSelect: (typeId: string | null) => void
}) {
  if (props.options.length < 2 && !props.active) return null
  return (
    <div className='relative size-11 shrink-0'>
      <GlassButton
        size='md'
        icon={<ListFilter />}
        tabIndex={-1}
        aria-hidden='true'
        pull={false}
        className='pointer-events-none size-11 !px-0'
      />
      {props.active ? (
        <span
          aria-hidden='true'
          className='absolute top-1.5 right-1.5 size-2 rounded-full bg-primary ring-2 ring-background'
        />
      ) : null}
      <select
        aria-label={
          props.active
            ? `Filter by agent type: ${props.active.label}`
            : 'Filter by agent type'
        }
        value={props.active?.id ?? ''}
        onChange={(event) => props.onSelect(event.target.value || null)}
        className='absolute inset-0 size-full cursor-pointer touch-manipulation appearance-none rounded-full opacity-0'
      >
        <option value=''>All agents</option>
        {props.options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}
