import type { ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'

import { GlassButton } from '../../../../../vendor/liquid-glass'

/** The phone app's top bar: a back link, the title, and one optional action. */
export function PhoneHeader(props: {
  title: string
  subtitle?: string
  backHref?: string
  action?: ReactNode
}) {
  return (
    <header className='sticky top-0 z-10 flex shrink-0 items-center gap-2 border-b bg-background/95 px-3 pt-[calc(env(safe-area-inset-top,0px)+0.75rem)] pb-3 backdrop-blur'>
      {props.backHref ? (
        <GlassButton
          asChild
          size='md'
          icon={<ChevronLeft />}
          aria-label='Back'
          className='-ml-1 w-10 !px-0'
        >
          <a href={props.backHref} />
        </GlassButton>
      ) : null}
      <div className='flex min-w-0 flex-1 flex-col'>
        <h1 className='truncate text-base font-semibold'>{props.title}</h1>
        {props.subtitle ? (
          <p className='truncate text-xs text-muted-foreground'>{props.subtitle}</p>
        ) : null}
      </div>
      {props.action}
    </header>
  )
}
