import type { ReactNode } from 'react'

/** One labelled part of a decision or draft, such as its rationale or trade-offs. */
export function DecisionField(props: { label: string; children: ReactNode }) {
  return (
    <div>
      <h3 className='mb-1 text-xs font-medium text-muted-foreground'>{props.label}</h3>
      {props.children}
    </div>
  )
}
