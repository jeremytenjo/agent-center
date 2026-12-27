import { useRef, useState, type RefObject } from 'react'
import { FolderGit2Icon, Loader2Icon } from 'lucide-react'
import { cn } from 'cn'

import { Button } from '../../../components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '../../../components/ui/card'
import { PinStateIcon } from '../../../components/ui/PinStateIcon'
import { WorkingBorder } from '../../../components/ui/WorkingBorder/WorkingBorder'
import type { HostProject } from '../../../utils/host/host/hostProjects'

/**
 * Project cards, opened by click or keyboard: arrows move between the
 * available projects, and Up from the first or Escape returns to the search
 * field. The page and the phone's search sheet both show it.
 */
export function ProjectCardList(props: {
  projects: HostProject[]
  busy: boolean
  /** On the Mac each card can be pinned. */
  manages: boolean
  searchRef: RefObject<HTMLInputElement | null>
  /** The list, for `focusProjectCard` from the search field. */
  listRef?: RefObject<HTMLUListElement | null>
  onOpen: (project: HostProject) => void
  onTogglePin: (project: HostProject) => void
}) {
  const resultRefs = useRef(new Map<string, HTMLDivElement>())
  const available = props.projects.filter((project) => project.available)
  return (
    <ul ref={props.listRef} className='grid gap-3 sm:grid-cols-2 xl:grid-cols-3'>
      {props.projects.map((project) => {
        const running = (project.runningCount ?? 0) > 0
        return (
          <li key={project.key}>
            <Card
              ref={(element) => {
                if (element) resultRefs.current.set(project.key, element)
                else resultRefs.current.delete(project.key)
              }}
              role='button'
              tabIndex={project.available ? 0 : -1}
              aria-disabled={props.busy || !project.available || undefined}
              aria-label={
                project.available
                  ? `Open ${project.name}`
                  : `${project.name} folder unavailable`
              }
              className={cn(
                'group relative h-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                running && 'ring-0',
                project.available ? 'cursor-pointer hover:bg-muted/40' : 'opacity-60',
              )}
              onKeyDown={(event) => {
                if (event.target !== event.currentTarget || event.nativeEvent.isComposing)
                  return
                if (event.key === 'Escape') {
                  event.preventDefault()
                  props.searchRef.current?.focus()
                  return
                }
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  const index = available.findIndex((item) => item.key === project.key)
                  if (event.key === 'ArrowUp' && index === 0)
                    props.searchRef.current?.focus()
                  else {
                    const next = available[index + (event.key === 'ArrowDown' ? 1 : -1)]
                    if (next) resultRefs.current.get(next.key)?.focus()
                  }
                  return
                }
                if (
                  event.target === event.currentTarget &&
                  (event.key === 'Enter' || event.key === ' ')
                ) {
                  event.preventDefault()
                  if (!props.busy && project.available) props.onOpen(project)
                }
              }}
              onClick={() => {
                if (!props.busy && project.available) props.onOpen(project)
              }}
            >
              {running ? <WorkingBorder className='inset-0' /> : null}
              <CardHeader>
                <div className='flex min-w-0 items-center gap-3'>
                  <ProjectLogo favicon={project.favicon} />
                  <div className='min-w-0'>
                    <CardTitle>{project.name}</CardTitle>
                    {project.path ? (
                      <CardDescription className='break-all'>
                        {project.path}
                      </CardDescription>
                    ) : null}
                    {!project.available ? (
                      <p className='mt-1 text-xs text-muted-foreground'>
                        Folder unavailable
                      </p>
                    ) : null}
                  </div>
                  <div className='ml-auto flex shrink-0 items-center gap-1.5'>
                    <ProjectActivityBadges
                      runningCount={project.runningCount ?? 0}
                      unreadCount={project.unreadCount ?? 0}
                    />
                    {props.manages ? (
                      <Button
                        variant='ghost'
                        size='icon'
                        className={cn(
                          'shrink-0 transition-opacity',
                          // Unpinned cards show the pin on hover or focus; a pinned
                          // card keeps its filled pin so its state stays visible.
                          // Touch screens without hover always show it.
                          !project.pinned &&
                            '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100',
                        )}
                        aria-label={`${project.pinned ? 'Unpin' : 'Pin'} ${project.name}`}
                        title={project.pinned ? 'Unpin project' : 'Pin project'}
                        aria-pressed={project.pinned === true}
                        disabled={props.busy}
                        onClick={(event) => {
                          event.stopPropagation()
                          props.onTogglePin(project)
                        }}
                      >
                        <PinStateIcon pinned={project.pinned === true} />
                      </Button>
                    ) : null}
                  </div>
                </div>
              </CardHeader>
            </Card>
          </li>
        )
      })}
    </ul>
  )
}

/** Focuses the first or last available card, for arrow keys in the search field. */
export function focusProjectCard(
  list: HTMLElement | null,
  edge: 'first' | 'last',
): boolean {
  const cards = [
    ...(list?.querySelectorAll<HTMLElement>('[role="button"][tabindex="0"]') ?? []),
  ]
  const card = edge === 'first' ? cards[0] : cards.at(-1)
  card?.focus()
  return Boolean(card)
}

function ProjectActivityBadges(props: { runningCount: number; unreadCount: number }) {
  if (props.runningCount === 0 && props.unreadCount === 0) return null
  const runningLabel = `${props.runningCount} running ${props.runningCount === 1 ? 'agent' : 'agents'}`
  const unreadLabel = `${props.unreadCount} unread ${props.unreadCount === 1 ? 'response' : 'responses'}`
  return (
    <>
      {props.runningCount > 0 ? (
        <span
          title={runningLabel}
          aria-label={runningLabel}
          className='inline-flex items-center gap-1 rounded-full border border-border bg-muted/80 px-2 py-0.5 text-xs font-medium text-foreground tabular-nums'
        >
          <Loader2Icon
            aria-hidden='true'
            className='size-3 animate-spin text-muted-foreground'
          />
          {props.runningCount}
        </span>
      ) : null}
      {props.unreadCount > 0 ? (
        <span
          title={unreadLabel}
          aria-label={unreadLabel}
          className='inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 py-0.5 text-xs font-medium text-primary-foreground tabular-nums'
        >
          {props.unreadCount}
        </span>
      ) : null}
    </>
  )
}

/** The project's logo; a missing one (the gateway answers 404) shows the folder icon. */
function ProjectLogo(props: { favicon?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  const src = props.favicon && props.favicon !== failed ? props.favicon : null
  return (
    <span className='flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted'>
      {src ? (
        <img
          src={src}
          alt=''
          className='size-full object-contain'
          onError={() => setFailed(src)}
        />
      ) : (
        <FolderGit2Icon aria-hidden='true' className='size-5 text-muted-foreground' />
      )}
    </span>
  )
}
