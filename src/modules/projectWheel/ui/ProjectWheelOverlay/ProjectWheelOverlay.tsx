import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { GlobeIcon, MailIcon, SettingsIcon, SparklesIcon } from 'lucide-react'

import { cn } from '../../../../lib/utils'
import {
  ADD_EXISTING_PROJECT_ITEM_ID,
  ADD_PROJECT_ITEM_ID,
  clampWheelCenter,
  initialWheelStack,
  reduceWheelStack,
  stackCenters,
  WHEEL_DIMENSIONS,
  WHEEL_GLOBAL_ACTIONS,
  wheelAtPoint,
  wheelPages,
  type HoldModifier,
  type Point,
  type ProjectWheelSnapshot,
  type WheelPageShape,
  type WheelStack,
  type WheelStackEvent,
} from '../../core'
import { ProjectWheel, WHEEL_SIZE } from '../ProjectWheel/ProjectWheel'
import { projectWheelBridge } from '../projectWheelBridge'
import { useProjectAccents } from '../useProjectAccents/useProjectAccents'

type Phase = 'hidden' | 'entering' | 'open' | 'closing'

type Action =
  | { type: 'reset' }
  | { type: 'event'; event: WheelStackEvent; pages: WheelPageShape[] }

function stackReducer(state: WheelStack, action: Action): WheelStack {
  if (action.type === 'reset') return initialWheelStack().state
  return reduceWheelStack({
    state,
    event: action.event,
    pages: action.pages,
    deadZone: WHEEL_DIMENSIONS.deadZone,
  }).state
}

const WHEEL_RADIUS = WHEEL_SIZE / 2
const GLOBAL_ACTION_SPACE = 86
const GLOBAL_ACTION_ICONS = {
  email: MailIcon,
  'personal-assistant': SparklesIcon,
  browser: GlobeIcon,
  settings: SettingsIcon,
}

const MODIFIER_KEYS: Record<string, HoldModifier> = {
  Alt: 'alt',
  Meta: 'meta',
  Control: 'control',
  Shift: 'shift',
}

/** Whether the shortcut's modifiers are down, or null when it has none. */
function modifiersHeld(props: {
  event: { altKey: boolean; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }
  modifiers: HoldModifier[]
}): boolean | null {
  if (props.modifiers.length === 0) return null
  const flags: Record<HoldModifier, boolean> = {
    alt: props.event.altKey,
    meta: props.event.metaKey,
    control: props.event.ctrlKey,
    shift: props.event.shiftKey,
  }
  return props.modifiers.every((modifier) => flags[modifier])
}

/**
 * The overlay page. The host opens it with the projects, the cursor and the
 * shortcut's modifiers; the wheel centers on the cursor and highlights the
 * wedge under the pointer, but opens a project only on a click, Enter or a
 * number key. Hovering More projects opens another wheel beside it with the
 * next projects; every opened wheel stays open until the overlay closes. The hub's Add project (N) and Add existing project (O) buttons
 * start those flows on the Projects page.
 * Letting go of the shortcut, Escape or a click outside dismisses.
 */
export function ProjectWheelOverlay() {
  const { bridge } = projectWheelBridge()
  const [snapshot, setSnapshot] = useState<ProjectWheelSnapshot>({ projects: [] })
  const [phase, setPhase] = useState<Phase>('hidden')
  const [center, setCenter] = useState<Point>({ x: 0, y: 0 })
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [holdModifiers, setHoldModifiers] = useState<HoldModifier[]>([])
  const [stack, dispatch] = useReducer(stackReducer, initialWheelStack().state)
  const { pages } = useMemo(() => wheelPages({ projects: snapshot.projects }), [snapshot])
  const shapes = useMemo<WheelPageShape[]>(
    () =>
      pages.map((items) => {
        const moreIndex = items.findIndex((item) => item.kind === 'more-projects')
        return { count: items.length, moreIndex: moreIndex < 0 ? null : moreIndex }
      }),
    [pages],
  )
  const depth = Math.min(stack.depth, pages.length)
  const { centers } = useMemo(
    () =>
      stackCenters({
        first: center,
        pages: shapes,
        depth,
        radius: WHEEL_RADIUS,
        width: size.width,
        height: size.height,
      }),
    [center, shapes, depth, size],
  )
  const { accents } = useProjectAccents({ projects: snapshot.projects })
  const live = useRef({ pages, shapes, centers, holdModifiers, phase })
  live.current = { pages, shapes, centers, holdModifiers, phase }
  const send = (event: WheelStackEvent): void =>
    dispatch({ type: 'event', event, pages: live.current.shapes })
  const runAction = (itemId: string): void => {
    if (!bridge || live.current.phase === 'hidden' || live.current.phase === 'closing')
      return
    setPhase('closing')
    live.current.phase = 'closing'
    void bridge.activate(itemId).catch(() => undefined)
  }
  const runActionRef = useRef(runAction)
  runActionRef.current = runAction

  useEffect(() => {
    if (!bridge) return
    let frame = 0
    const unsubscribe = [
      bridge.onOpen((opening) => {
        cancelAnimationFrame(frame)
        dispatch({ type: 'reset' })
        setSnapshot(opening.snapshot)
        setHoldModifiers(opening.holdModifiers)
        setSize(opening.size)
        setCenter(
          clampWheelCenter({
            point: opening.cursor,
            width: opening.size.width,
            height: opening.size.height,
            radius: WHEEL_RADIUS,
            topInset: GLOBAL_ACTION_SPACE,
          }).center,
        )
        setPhase('entering')
        // Paint the starting frame first so the opening transition runs.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => setPhase('open'))
        })
      }),
      bridge.onState(setSnapshot),
      bridge.onCycle((step) =>
        dispatch({
          type: 'event',
          event: { type: 'cycle', step },
          pages: live.current.shapes,
        }),
      ),
      bridge.onClose(() => {
        cancelAnimationFrame(frame)
        setPhase((current) => (current === 'hidden' ? current : 'closing'))
      }),
    ]
    return () => {
      cancelAnimationFrame(frame)
      unsubscribe.forEach((stop) => stop())
    }
  }, [bridge])

  useEffect(() => {
    const keyDown = (event: KeyboardEvent): void => {
      if (live.current.phase === 'hidden' || live.current.phase === 'closing') return
      const digit = /^Digit([1-8])$/.exec(event.code)
      const globalAction = WHEEL_GLOBAL_ACTIONS.find(
        (action) => action.key === event.code,
      )
      if (event.key === 'Escape') send({ type: 'cancel' })
      else if (event.key === 'Tab') send({ type: 'cycle', step: event.shiftKey ? -1 : 1 })
      else if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
        send({ type: 'cycle', step: 1 })
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
        send({ type: 'cycle', step: -1 })
      // Space stays out: it is part of the default shortcut.
      else if (event.key === 'Enter') send({ type: 'confirm' })
      else if (event.code === 'KeyN') runActionRef.current(ADD_PROJECT_ITEM_ID)
      else if (event.code === 'KeyO') runActionRef.current(ADD_EXISTING_PROJECT_ITEM_ID)
      else if (globalAction) runActionRef.current(globalAction.id)
      else if (digit) {
        send({ type: 'select', index: Number(digit[1]) - 1 })
        send({ type: 'confirm' })
      } else return
      event.preventDefault()
    }
    const keyUp = (event: KeyboardEvent): void => {
      if (live.current.phase === 'hidden' || live.current.phase === 'closing') return
      const modifier = MODIFIER_KEYS[event.key]
      if (modifier && live.current.holdModifiers.includes(modifier))
        send({ type: 'release' })
    }
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    return () => {
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', keyUp)
    }
  }, [])

  // Hand a finished interaction to the host once.
  const handled = useRef<WheelStack['action']>(null)
  useEffect(() => {
    const action = stack.action
    if (!action || handled.current === action || !bridge) return
    handled.current = action
    setPhase('closing')
    if (action.kind === 'dismiss') return bridge.dismiss()
    const item = live.current.pages[action.wheel]?.[action.index]
    if (item) void bridge.activate(item.id).catch(() => undefined)
    else bridge.dismiss()
  }, [stack.action, bridge])

  const visible = phase === 'open'
  return (
    <div
      className={cn(
        'fixed inset-0 bg-background/30',
        phase === 'open'
          ? 'opacity-100 transition-opacity duration-150 ease-out'
          : phase === 'closing'
            ? 'opacity-0 transition-opacity duration-100 ease-in'
            : 'opacity-0',
        'motion-reduce:transition-none',
      )}
      onPointerMove={(event) => {
        const pointer = { x: event.clientX, y: event.clientY }
        const { centers: open } = live.current
        const { wheel } = wheelAtPoint({
          point: pointer,
          centers: open,
          radius: WHEEL_RADIUS,
        })
        // Outside every wheel the newest one takes the pointer's direction.
        const origin = open[wheel ?? open.length - 1] ?? { x: 0, y: 0 }
        // Over the hub's button no wedge is selected, even past the dead zone.
        const onAction =
          event.target instanceof Element && event.target.closest('[data-wheel-action]')
        send({
          type: 'pointer',
          wheel,
          point: onAction
            ? { x: 0, y: 0 }
            : { x: pointer.x - origin.x, y: pointer.y - origin.y },
          modifiersHeld: modifiersHeld({ event, modifiers: live.current.holdModifiers }),
        })
      }}
      onPointerDown={(event) => {
        // Anywhere but the wheel itself dismisses it.
        if (
          !(
            event.target instanceof Element &&
            event.target.closest('svg, [data-wheel-action]')
          )
        )
          send({ type: 'cancel' })
      }}
    >
      {pages.slice(0, depth).map((items, wheel) => {
        const wheelCenter = centers[wheel] ?? center
        return (
          <div
            key={wheel}
            className={cn(
              'absolute',
              wheel > 0
                ? 'animate-in duration-150 fade-in-0 zoom-in-95 motion-reduce:animate-none'
                : visible
                  ? 'scale-100 transition-transform duration-150 ease-out'
                  : phase === 'closing'
                    ? 'scale-100'
                    : 'scale-96',
              'motion-reduce:scale-100 motion-reduce:transition-none',
            )}
            style={{
              left: wheelCenter.x - WHEEL_RADIUS,
              top: wheelCenter.y - WHEEL_RADIUS,
            }}
          >
            <ProjectWheel
              items={items}
              selection={stack.active === wheel ? stack.selection : null}
              expandedIndex={wheel < depth - 1 ? shapes[wheel]?.moreIndex : null}
              title={wheel === 0 ? 'Switch project' : 'More projects'}
              showActions={wheel === 0}
              accents={accents}
              onActivate={(index) => {
                send({ type: 'select', index, wheel })
                send({ type: 'confirm' })
              }}
              onAddProject={() => runAction(ADD_PROJECT_ITEM_ID)}
              onAddExistingProject={() => runAction(ADD_EXISTING_PROJECT_ITEM_ID)}
            />
          </div>
        )
      })}
      <div
        role='group'
        aria-label='Agent Center pages'
        className='absolute z-10 flex -translate-x-1/2 items-center gap-2'
        style={{
          left: center.x,
          top: Math.max(0, center.y - WHEEL_RADIUS - GLOBAL_ACTION_SPACE),
        }}
      >
        {WHEEL_GLOBAL_ACTIONS.map((action) => {
          const Icon = GLOBAL_ACTION_ICONS[action.page]
          const key = action.key.slice(-1)
          return (
            <button
              key={action.id}
              type='button'
              data-wheel-action=''
              aria-keyshortcuts={key}
              title={`${action.label} (${key})`}
              onClick={() => runAction(action.id)}
              className='group relative flex h-[76px] min-w-28 flex-col items-center justify-center gap-1.5 overflow-hidden rounded-xl border border-border bg-card/95 px-4 text-xs font-medium text-foreground/75 shadow-md transition-colors duration-150 hover:border-info/40 hover:text-foreground focus-visible:border-info/40 focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none'
            >
              {/* Gradients don't transition, so the hover fades an overlay in. */}
              <span
                aria-hidden='true'
                className='pointer-events-none absolute inset-0 bg-linear-to-t from-info/25 via-info/10 to-transparent opacity-0 transition-opacity duration-150 ease-out group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none'
              />
              <span className='relative flex size-9 items-center justify-center rounded-[10px] bg-muted transition-colors duration-150 group-hover:bg-info/15 group-focus-visible:bg-info/15 motion-reduce:transition-none'>
                <Icon
                  aria-hidden='true'
                  className='size-4.5 text-muted-foreground transition-colors duration-150 group-hover:text-foreground group-focus-visible:text-foreground motion-reduce:transition-none'
                />
              </span>
              <span className='relative text-center whitespace-nowrap'>
                {action.label}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
