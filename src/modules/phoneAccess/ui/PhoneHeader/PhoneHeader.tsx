import type { ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'

import { GlassButton } from '../../../../../vendor/liquid-glass'

/** The phone app's top bar: a back link, the title, optional live status, and an action. */
export function PhoneHeader(props: {
  title: string
  subtitle?: string
  status?: 'working'
  backHref?: string
  action?: ReactNode
}) {
  return (
    <header className='sticky top-0 z-10 flex shrink-0 items-center gap-2 border-b bg-background/95 pt-[calc(env(safe-area-inset-top,0px)+0.5rem)] pr-[max(env(safe-area-inset-right,0px),0.75rem)] pb-2.5 pl-[max(env(safe-area-inset-left,0px),0.75rem)] backdrop-blur-md'>
      {props.backHref ? (
        <GlassButton
          asChild
          size='md'
          icon={<ChevronLeft />}
          aria-label='Back'
          className='-ml-1 size-11 touch-manipulation !px-0'
        >
          <a href={props.backHref} />
        </GlassButton>
      ) : null}
      <div className='flex min-w-0 flex-1 flex-col justify-center'>
        <h1 className='truncate text-base leading-tight font-semibold tracking-tight'>
          {props.title}
        </h1>
        {props.subtitle || props.status === 'working' ? (
          <p className='flex items-center gap-1.5 truncate text-xs text-muted-foreground'>
            {props.status === 'working' ? (
              <span
                aria-hidden='true'
                className='size-1.5 shrink-0 rounded-full bg-primary motion-safe:animate-pulse'
              />
            ) : null}
            <span className='truncate'>
              {props.subtitle ?? (props.status === 'working' ? 'Working…' : '')}
            </span>
          </p>
        ) : null}
      </div>
      {props.action ? (
        <div className='flex shrink-0 items-center gap-1.5'>{props.action}</div>
      ) : null}
    </header>
  )
}
