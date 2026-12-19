import type { ReactNode } from 'react'

import { GlassTabs } from '../../../../../vendor/liquid-glass'

export type PhoneSectionTabOption<T extends string> = {
  value: T
  label: ReactNode
  icon?: ReactNode
  'aria-label'?: string
}

/**
 * Shared full-width Liquid Glass section tab bar used across PWA pages
 * (e.g. Project sections and Personal Assistant sections).
 */
export function PhoneSectionTabs<T extends string>(props: {
  ariaLabel: string
  options: readonly PhoneSectionTabOption<T>[]
  value: T
  onValueChange: (value: T) => void
}) {
  return (
    <div className='border-b border-border/60 bg-background px-3 py-2'>
      <GlassTabs
        aria-label={props.ariaLabel}
        size='lg'
        value={props.value}
        options={props.options}
        className='w-full [&_[role=radio]]:h-10 [&_[role=radio]]:min-w-0 [&_[role=radio]]:flex-1 [&_[role=radio]]:basis-0 [&_[role=radio]]:px-2.5 [&_[role=radio]]:text-[13px] [&_[role=radio]]:touch-manipulation'
        onValueChange={props.onValueChange}
      />
    </div>
  )
}
