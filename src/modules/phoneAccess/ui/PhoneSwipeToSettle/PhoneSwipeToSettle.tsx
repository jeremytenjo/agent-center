import { type ReactNode, useEffect, useRef } from 'react'
import { Undo2 } from 'lucide-react'

import { GlassButton } from '../../../../../vendor/liquid-glass'
import { cn } from '../../../../lib/utils'

const ACTIVATE_THRESHOLD = 0.8
const COMMIT_THRESHOLD = 0.2

const needsScrollWorkaround = (): boolean =>
  typeof CSS !== 'undefined' && !CSS.supports('scroll-initial-target', 'nearest')

/**
 * One swipeable conversation row backed by CSS Scroll Snap + IntersectionObserver.
 * Swiping either direction past the commit threshold animates the row away and
 * invokes `onSettle`.
 */
export function PhoneSwipeToSettleRow(props: {
  id: string
  label: string
  disabled?: boolean
  /** Swipe action shown behind the row; `archive` swaps the check for an archive box. */
  action?: 'settle' | 'archive'
  onSettle: (id: string) => void
  children: ReactNode
}) {
  const itemRef = useRef<HTMLLIElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const onSettleRef = useRef(props.onSettle)
  onSettleRef.current = props.onSettle

  useEffect(() => {
    const item = itemRef.current
    const track = trackRef.current
    const content = contentRef.current
    if (!item || !track || !content || props.disabled) return

    let innerObserver: IntersectionObserver | null = null
    let resizeObserver: ResizeObserver | null = null
    let committed = false
    let safariTimer: number | null = null
    const workaround = needsScrollWorkaround()

    const commit = async (
      direction: 'left' | 'right',
      entry: IntersectionObserverEntry,
    ): Promise<void> => {
      if (committed) return
      committed = true
      innerObserver?.disconnect()
      resizeObserver?.disconnect()
      viewportObserver.unobserve(item)

      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const opts: KeyframeAnimationOptions = {
        duration: reduce ? 150 : 280,
        easing: 'ease',
        fill: 'forwards',
      }
      const rect = entry.boundingClientRect
      const rootLeft = entry.rootBounds?.x ?? track.getBoundingClientRect().x
      const x = rect.x - rootLeft
      const translate = direction === 'left' ? rect.width - x : -(x + rect.width)

      item.classList.add('is-removing')
      item.animate([{ height: `${rect.height}px` }, { height: '0px' }], opts)
      if (!reduce) content.animate([{ translate: `${translate}px` }], opts)
      await Promise.allSettled(
        item.getAnimations({ subtree: true }).map((animation) => animation.finished),
      )

      // Safari scroll-latching guard: keep the collapsed inert node briefly so
      // momentum doesn't transfer to the next row.
      if ('GestureEvent' in window) {
        item.inert = true
        safariTimer = window.setTimeout(() => {
          onSettleRef.current(props.id)
        }, 120)
      } else {
        onSettleRef.current(props.id)
      }
    }

    const setup = (): void => {
      if (item.classList.contains('is-initialized')) return
      item.classList.add('is-initialized')
      if (workaround) {
        track.scrollLeft = track.clientWidth
        resizeObserver = new ResizeObserver(() => {
          if (!committed) track.scrollLeft = track.clientWidth
        })
        resizeObserver.observe(track)
      }
      innerObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1]
          if (!entry || committed) return
          const ratio = entry.intersectionRatio
          const rootLeft = entry.rootBounds?.x ?? 0
          const direction: 'left' | 'right' =
            entry.boundingClientRect.x - rootLeft > 0 ? 'left' : 'right'

          if (ratio < COMMIT_THRESHOLD) {
            void commit(direction, entry)
            return
          }
          item.classList.toggle('is-activating', ratio < ACTIVATE_THRESHOLD)
          if (entry.boundingClientRect.x !== rootLeft) {
            item.dataset.swipeDirection = direction
          }
        },
        {
          root: track,
          threshold: [COMMIT_THRESHOLD, ACTIVATE_THRESHOLD],
        },
      )
    }

    const viewportObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (committed) return
        if (entry.isIntersecting) {
          setup()
          innerObserver?.observe(content)
        } else {
          innerObserver?.unobserve(content)
        }
      })
    })
    viewportObserver.observe(item)

    return () => {
      viewportObserver.disconnect()
      innerObserver?.disconnect()
      resizeObserver?.disconnect()
      if (safariTimer !== null) window.clearTimeout(safariTimer)
    }
  }, [props.id, props.disabled])

  return (
    <li
      ref={itemRef}
      className={cn(
        'phone-swipe-item',
        props.action === 'archive' && 'phone-swipe-item--archive',
      )}
    >
      <div ref={trackRef} className='phone-swipe-track'>
        <div ref={contentRef} className='phone-swipe-content'>
          {props.children}
        </div>
      </div>
    </li>
  )
}

/** Non-blocking bottom toast with Undo after settling a conversation. */
export function PhoneSettleToast(props: {
  settled: { id: string; title: string } | null
  /** Past-tense verb for the toast, for example `Archived`. Defaults to `Settled`. */
  verb?: string
  hasBottomTabs?: boolean
  undoing?: boolean
  onUndo: () => void
}) {
  return (
    <>
      <p role='status' className='sr-only'>
        {props.settled ? `${props.verb ?? 'Settled'} ${props.settled.title}` : ''}
      </p>
      {props.settled ? (
        <div
          className={
            props.hasBottomTabs
              ? 'pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+5.25rem)] z-30 flex justify-center px-3'
              : 'pointer-events-none fixed inset-x-0 bottom-[max(env(safe-area-inset-bottom,0px),1rem)] z-30 flex justify-center px-3'
          }
        >
          <div className='pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-2xl border bg-popover/95 py-2 pr-2 pl-4 shadow-xl backdrop-blur-md'>
            <span className='min-w-0 flex-1 truncate text-sm text-popover-foreground'>
              {props.verb ?? 'Settled'}{' '}
              <span className='font-medium'>{props.settled.title}</span>
            </span>
            <GlassButton
              size='sm'
              icon={<Undo2 />}
              iconPosition='start'
              disabled={props.undoing}
              className='min-h-9 shrink-0 touch-manipulation'
              onClick={props.onUndo}
            >
              Undo
            </GlassButton>
          </div>
        </div>
      ) : null}
    </>
  )
}
