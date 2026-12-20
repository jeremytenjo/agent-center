import type { ReactNode } from 'react'

import { Tabs, TabsList, TabsTrigger } from '../../../../components/ui/tabs'

export type PhoneSectionTabOption<T extends string> = {
  value: T
  label: ReactNode
  icon?: ReactNode
  'aria-label'?: string
}

/**
 * Shared full-width section tab bar used across PWA pages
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
      <Tabs
        value={props.value}
        onValueChange={(value) => {
          const option = props.options.find((candidate) => candidate.value === value)
          if (option) props.onValueChange(option.value)
        }}
      >
        <TabsList variant='pill' aria-label={props.ariaLabel} className='w-full'>
          {props.options.map((option) => (
            <TabsTrigger
              key={option.value}
              value={option.value}
              aria-label={option['aria-label']}
              className='h-10 min-w-0 basis-0 touch-manipulation px-2.5 text-[13px]'
            >
              {option.icon}
              {option.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  )
}
