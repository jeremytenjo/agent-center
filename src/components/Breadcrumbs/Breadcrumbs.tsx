import { ChevronRightIcon } from 'lucide-react'
import { cn } from '../../lib/utils'

export type BreadcrumbItem = {
  label: string
  href?: string
}

export function Breadcrumbs(props: {
  items: BreadcrumbItem[]
  compact?: boolean
  label?: string
}) {
  return (
    <nav
      aria-label={props.label ?? 'Breadcrumb'}
      className={cn(props.compact ? 'min-w-0 overflow-x-auto' : 'mb-3')}
    >
      <ol
        className={cn(
          'flex items-center gap-1.5 text-xs text-muted-foreground',
          props.compact ? 'w-max whitespace-nowrap' : 'flex-wrap',
        )}
      >
        {props.items.map((item, index) => {
          const current = index === props.items.length - 1
          return (
            <li key={`${item.label}-${index}`} className='flex items-center gap-1.5'>
              {index > 0 ? (
                <ChevronRightIcon aria-hidden='true' className='size-3 shrink-0' />
              ) : null}
              {item.href && !current ? (
                <a
                  href={item.href}
                  className='rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
                >
                  {item.label}
                </a>
              ) : (
                <span
                  aria-current={current ? 'page' : undefined}
                  className={current ? 'text-foreground' : undefined}
                >
                  {item.label}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
