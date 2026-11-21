import type { FeatureTab } from '../../hooks/useHashRoute'
import { FEATURE_TABS } from '../../hooks/useHashRoute'

export type FeatureTabStatus = Record<FeatureTab, { detail: string; complete: boolean }>

export function FeatureProgress(props: {
  tabStatus: FeatureTabStatus
  tabs: FeatureTab[]
}) {
  const steps = props.tabs.map((id) => {
    const tab = FEATURE_TABS.find((candidate) => candidate.id === id)
    return {
      id,
      label: tab?.label ?? id,
      ...props.tabStatus[id],
    }
  })
  const completed = steps.filter((step) => step.complete).length
  const percent = Math.round((completed / steps.length) * 100)

  return (
    <section className='border-b border-border bg-card px-4 py-5 sm:px-5'>
      <div className='flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4'>
        <p className='text-xs font-medium text-muted-foreground'>Feature readiness</p>
        <h2 className='mt-1 text-sm font-medium'>
          {completed} of {steps.length} sections complete
        </h2>
      </div>
      <div>
        <p className='mt-1 text-xs text-muted-foreground'>
          {completed === steps.length
            ? 'Every section is complete.'
            : 'Select a tab to review its state. Checkmarks mark completed work.'}
        </p>
      </div>

      <div
        className='mt-4 h-1.5 overflow-hidden rounded-full bg-muted'
        role='progressbar'
        aria-label='Feature readiness'
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div
          className='h-full rounded-full bg-primary transition-[width] duration-300'
          style={{ width: `${percent}%` }}
        />
      </div>
    </section>
  )
}
