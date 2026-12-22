import type { ComponentType, ReactNode } from 'react'

export type PanelTitleProps = {
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' }>
  label: ReactNode
  /** Trailing content after the label, such as a count badge. */
  children?: ReactNode
}

/** A workspace panel tab title: the panel's icon, its label, and an optional badge. */
export function PanelTitle(props: PanelTitleProps) {
  const Icon = props.icon
  return (
    <span className='inline-flex items-center gap-2'>
      <Icon aria-hidden='true' className='size-3.5' />
      {props.label}
      {props.children}
    </span>
  )
}
