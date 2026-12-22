import { ChevronRightIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export type BreadcrumbItem = {
  label: string
  href?: string
  content?: ReactNode
}

export function Breadcrumbs(props: { items: BreadcrumbItem[]; className?: string }) {
  return (
    <nav aria-label='Breadcrumb' className={props.className ?? 'mb-3'}>
      <ol className='flex items-center gap-1.5 text-xs text-muted-foreground'>
        {props.items.map((item, index) => {
          const current = index === props.items.length - 1
          return (
            <li
              key={`${item.label}-${index}`}
              className='flex min-w-0 items-center gap-1.5 first:shrink-0'
            >
              {index > 0 ? (
                <ChevronRightIcon aria-hidden='true' className='size-3 shrink-0' />
              ) : null}
              {item.content ??
                (item.href && !current ? (
                  <a
                    href={item.href}
                    className='truncate rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
                  >
                    {item.label}
                  </a>
                ) : (
                  <span
                    aria-current={current ? 'page' : undefined}
                    className={current ? 'truncate text-foreground' : 'truncate'}
                  >
                    {item.label}
                  </span>
                ))}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
