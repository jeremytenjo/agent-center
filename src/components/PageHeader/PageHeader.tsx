import type { ReactNode } from 'react'
import { TabsList, TabsTrigger } from '../ui/tabs'

export function PageHeader(props: { title: ReactNode; actions?: ReactNode }) {
  return (
    <header className='shrink-0 border-b border-border bg-background'>
      <div className='flex min-h-[4.5rem] w-full flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-4 sm:px-6'>
        <div className='flex min-w-0 items-center gap-3 text-base font-medium'>
          {props.title}
        </div>
        {props.actions && (
          <div className='flex min-w-0 flex-wrap items-center gap-2'>{props.actions}</div>
        )}
      </div>
    </header>
  )
}

export function PageHeaderTabs(props: {
  label: string
  tabs: { id: string; label: string }[]
  actions?: ReactNode
}) {
  return (
    <div className='flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2 sm:px-6'>
      <div className='min-w-0 flex-1 overflow-x-auto'>
        <TabsList
          variant='pill'
          aria-label={props.label}
          className='border-0 bg-transparent'
        >
          {props.tabs.map(({ id, label }) => (
            <TabsTrigger
              key={id}
              value={id}
              className='h-auto rounded-lg px-3 py-1.5 underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring data-active:font-semibold data-active:underline'
            >
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {props.actions}
    </div>
  )
}
