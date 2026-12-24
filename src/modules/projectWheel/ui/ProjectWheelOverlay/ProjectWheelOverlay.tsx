import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'

import {
  ADD_EXISTING_PROJECT_ITEM_ID,
  ADD_PROJECT_ITEM_ID,
  type HoldModifier,
  type Point,
  type ProjectWheelSnapshot,
} from '../../core/projectWheelTypes'
import {
  clampWheelCenter,
  WHEEL_DIMENSIONS,
} from '../../core/wheelGeometry/wheelGeometry'
import {
  initialWheelStack,
  reduceWheelStack,
  stackCenters,
  wheelAtPoint,
  type WheelPageShape,
  type WheelStack,
  type WheelStackEvent,
} from '../../core/wheelStack/wheelStack'
import { wheelPages } from '../../core/wheelItems/wheelItems'
import { ProjectWheel, WHEEL_SIZE } from '../ProjectWheel/ProjectWheel'
import { projectWheelBridge } from '../projectWheelBridge'
import { useProjectAccents } from '../useProjectAccents/useProjectAccents'
import { WheelGlobalActions } from './WheelGlobalActions/WheelGlobalActions'
import { useWheelKeys } from './useWheelKeys/useWheelKeys'

type Phase = 'hidden' | 'open' | 'closing'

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

type WheelBridge = NonNullable<ReturnType<typeof projectWheelBridge>['bridge']>
type WheelOpening = Parameters<Parameters<WheelBridge['onOpen']>[0]>[0]

/** Follows the host: it opens the wheel, updates its projects, cycles and closes it. */
function useWheelOpening(props: {
  bridge: WheelBridge | null | undefined
  onOpen: (opening: WheelOpening) => void
  onState: (snapshot: ProjectWheelSnapshot) => void
  onCycle: (step: Parameters<Parameters<WheelBridge['onCycle']>[0]>[0]) => void
  onClose: () => void
}) {
  const handlers = useRef(props)
  handlers.current = props
  const { bridge } = props
  useEffect(() => {
    if (!bridge) return
    const unsubscribe = [
      bridge.onOpen((opening) => handlers.current.onOpen(opening)),
      bridge.onState((snapshot) => handlers.current.onState(snapshot)),
      bridge.onCycle((step) => handlers.current.onCycle(step)),
      bridge.onClose(() => handlers.current.onClose()),
    ]
    return () => {
      unsubscribe.forEach((stop) => stop())
    }
  }, [bridge])
}

/** The wheel event for a pointer move over the overlay. */
function pointerEvent(props: {
  event: {
    clientX: number
    clientY: number
    target: EventTarget | null
    altKey: boolean
    metaKey: boolean
    ctrlKey: boolean
    shiftKey: boolean
  }
  centers: Point[]
  holdModifiers: HoldModifier[]
}): WheelStackEvent {
  const pointer = { x: props.event.clientX, y: props.event.clientY }
  const open = props.centers
  const { wheel } = wheelAtPoint({
    point: pointer,
    centers: open,
    radius: WHEEL_RADIUS,
  })
  // Outside every wheel the newest one takes the pointer's direction.
  const origin = open[wheel ?? open.length - 1] ?? { x: 0, y: 0 }
  // Over the hub's button no wedge is selected, even past the dead zone.
  const onAction =
    props.event.target instanceof Element &&
    props.event.target.closest('[data-wheel-action]')
  return {
    type: 'pointer',
    wheel,
    point: onAction
      ? { x: 0, y: 0 }
      : { x: pointer.x - origin.x, y: pointer.y - origin.y },
    modifiersHeld: modifiersHeld({ event: props.event, modifiers: props.holdModifiers }),
  }
}

type WheelProps = Parameters<typeof ProjectWheel>[0]

/** One wheel in the stack; wheels after the first fade in beside their parent. */
function StackedWheel(props: {
  items: WheelProps['items']
  wheel: number
  center: Point
  animateIn: boolean
  settled: boolean
  selection: WheelProps['selection']
  expandedIndex: WheelProps['expandedIndex']
  accents: WheelProps['accents']
  onActivate: (index: number) => void
  onAddProject: () => void
  onAddExistingProject: () => void
}) {
  const { wheel } = props
  return (
    <motion.div
      className='absolute'
      initial={{
        scale: props.animateIn ? (wheel > 0 ? 0.95 : 0.96) : 1,
        opacity: wheel > 0 ? 0 : 1,
      }}
      animate={{
        scale: props.settled ? 1 : 0.96,
        opacity: 1,
      }}
      transition={{ duration: props.animateIn ? 0.15 : 0, ease: 'easeOut' }}
      style={{
        left: props.center.x - WHEEL_RADIUS,
        top: props.center.y - WHEEL_RADIUS,
      }}
    >
      <ProjectWheel
        items={props.items}
        selection={props.selection}
        expandedIndex={props.expandedIndex}
        title={wheel === 0 ? 'Switch project' : 'More projects'}
        showActions={wheel === 0}
        accents={props.accents}
        onActivate={props.onActivate}
        onAddProject={props.onAddProject}
        onAddExistingProject={props.onAddExistingProject}
      />
    </motion.div>
  )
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
  const reducedMotion = useReducedMotion()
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

  useWheelOpening({
    bridge,
    onOpen: (opening) => {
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
      setPhase('open')
    },
    onState: setSnapshot,
    onCycle: (step) =>
      dispatch({
        type: 'event',
        event: { type: 'cycle', step },
        pages: live.current.shapes,
      }),
    onClose: () => setPhase((current) => (current === 'hidden' ? current : 'closing')),
  })

  useWheelKeys({ live, send, runAction: (itemId) => runActionRef.current(itemId) })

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
    <motion.div
      className='fixed inset-0 bg-background/30'
      initial={{ opacity: 0 }}
      animate={{ opacity: visible ? 1 : 0 }}
      transition={{
        duration: reducedMotion ? 0 : phase === 'closing' ? 0.1 : 0.15,
        ease: phase === 'closing' ? 'easeIn' : 'easeOut',
      }}
      onPointerMove={(event) =>
        send(
          pointerEvent({
            event,
            centers: live.current.centers,
            holdModifiers: live.current.holdModifiers,
          }),
        )
      }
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
      {pages.slice(0, depth).map((items, wheel) => (
        <StackedWheel
          key={wheel}
          items={items}
          wheel={wheel}
          center={centers[wheel] ?? center}
          animateIn={!reducedMotion}
          settled={Boolean(reducedMotion) || wheel > 0 || phase !== 'hidden'}
          selection={stack.active === wheel ? stack.selection : null}
          expandedIndex={wheel < depth - 1 ? shapes[wheel]?.moreIndex : null}
          accents={accents}
          onActivate={(index) => {
            send({ type: 'select', index, wheel })
            send({ type: 'confirm' })
          }}
          onAddProject={() => runAction(ADD_PROJECT_ITEM_ID)}
          onAddExistingProject={() => runAction(ADD_EXISTING_PROJECT_ITEM_ID)}
        />
      ))}
      <WheelGlobalActions
        center={center}
        top={Math.max(0, center.y - WHEEL_RADIUS - GLOBAL_ACTION_SPACE)}
        reducedMotion={Boolean(reducedMotion)}
        onAction={runAction}
      />
    </motion.div>
  )
}
