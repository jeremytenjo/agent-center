import type { MouseEvent } from 'react'
import { ArrowUpRightIcon } from 'lucide-react'

import { Button } from '../button'
import { cn } from 'cn'
import { withAgentCenterParams } from '../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { errorFixLinks } from '../../../utils/navigation/errorFixLinks/errorFixLinks'

/**
 * Links to the pages an error message names as the place to fix it, such as
 * General settings for a signed-out provider. Renders nothing when the message
 * names no page.
 */
export function ErrorFixLinks(props: { message: string | null; className?: string }) {
  const { links } = errorFixLinks({ message: props.message })
  if (!links.length) return null
  return (
    <div className={cn('flex flex-wrap gap-2', props.className)}>
      {links.map((link) => (
        <Button key={link.href} asChild size='xs' variant='outline'>
          <a href={link.href} onClick={(event) => openFixLink(event, link.href)}>
            {link.label}
            <ArrowUpRightIcon data-icon='inline-end' />
          </a>
        </Button>
      ))}
    </div>
  )
}

// Keep the open conversation and feature in the URL, as other settings links do.
function openFixLink(event: MouseEvent<HTMLAnchorElement>, href: string): void {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
  event.preventDefault()
  window.location.hash = withAgentCenterParams(href)
}

/** An inline error message with links to the pages that fix it. */
export function ErrorWithFix(props: { message: string; className?: string }) {
  return (
    <div role='alert' className={cn('flex flex-col items-start gap-2', props.className)}>
      <p className='text-pretty'>{props.message}</p>
      <ErrorFixLinks message={props.message} />
    </div>
  )
}
