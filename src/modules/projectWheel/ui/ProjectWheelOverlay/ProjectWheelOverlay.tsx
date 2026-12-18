import { useEffect, useMemo, useReducer, useRef, useState } from 'react'

import { cn } from '../../../../lib/utils'
import {
  ADD_EXISTING_PROJECT_ITEM_ID,
  ADD_PROJECT_ITEM_ID,
  clampWheelCenter,
  initialWheelInteraction,
  reduceWheelInteraction,
  WHEEL_DIMENSIONS,
  wheelItems,
  type HoldModifier,
  type Point,
  type ProjectWheelSnapshot,
  type WheelEvent,
  type WheelInteraction,
} from '../../core'
import { ProjectWheel, WHEEL_SIZE } from '../ProjectWheel/ProjectWheel'
import { projectWheelBridge } from '../projectWheelBridge'
import { useProjectAccents } from '../useProjectAccents/useProjectAccents'

type Phase = 'hidden' | 'entering' | 'open' | 'closing'

type Action = { type: 'reset' } | { type: 'event'; event: WheelEvent; count: number }

function interactionReducer(state: WheelInteraction, action: Action): WheelInteraction {
  if (action.type === 'reset') return initialWheelInteraction().state
  return reduceWheelInteraction({
    state,
    event: action.event,
    count: action.count,
    deadZone: WHEEL_DIMENSIONS.deadZone,
  }).state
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
 * number key. The hub's Add project (N) and Add existing project (O) buttons
 * start those flows on the Projects page.
 * Letting go of the shortcut, Escape or a click outside dismisses.
 */
export function ProjectWheelOverlay() {
  const { bridge } = projectWheelBridge()
  const [snapshot, setSnapshot] = useState<ProjectWheelSnapshot>({ projects: [] })
  const [phase, setPhase] = useState<Phase>('hidden')
  const [center, setCenter] = useState<Point>({ x: 0, y: 0 })
  const [holdModifiers, setHoldModifiers] = useState<HoldModifier[]>([])
  const [interaction, dispatch] = useReducer(
    interactionReducer,
    initialWheelInteraction().state,
  )
  const { items } = useMemo(() => wheelItems({ projects: snapshot.projects }), [snapshot])
  const { accents } = useProjectAccents({ projects: snapshot.projects })
  const live = useRef({ items, center, holdModifiers, phase })
  live.current = { items, center, holdModifiers, phase }
  const send = (event: WheelEvent): void =>
    dispatch({ type: 'event', event, count: live.current.items.length })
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
        setCenter(
          clampWheelCenter({
            point: opening.cursor,
            width: opening.size.width,
            height: opening.size.height,
            radius: WHEEL_SIZE / 2,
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
          count: live.current.items.length,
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
  const handled = useRef<WheelInteraction['action']>(null)
  useEffect(() => {
    const action = interaction.action
    if (!action || handled.current === action || !bridge) return
    handled.current = action
    setPhase('closing')
    if (action.kind === 'dismiss') return bridge.dismiss()
    const item = live.current.items[action.index]
    if (item) void bridge.activate(item.id).catch(() => undefined)
    else bridge.dismiss()
  }, [interaction.action, bridge])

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
        // Over the hub's button no wedge is selected, even past the dead zone.
        const onAction =
          event.target instanceof Element && event.target.closest('[data-wheel-action]')
        send({
          type: 'pointer',
          point: onAction
            ? { x: 0, y: 0 }
            : {
                x: event.clientX - live.current.center.x,
                y: event.clientY - live.current.center.y,
              },
          modifiersHeld: modifiersHeld({ event, modifiers: live.current.holdModifiers }),
        })
      }}
      onPointerDown={(event) => {
        // Anywhere but the wheel itself dismisses it.
        if (!(event.target instanceof Element && event.target.closest('svg')))
          send({ type: 'cancel' })
      }}
    >
      <div
        className={cn(
          'absolute',
          visible
            ? 'scale-100 transition-transform duration-150 ease-out'
            : phase === 'closing'
              ? 'scale-100'
              : 'scale-96',
          'motion-reduce:scale-100 motion-reduce:transition-none',
        )}
        style={{ left: center.x - WHEEL_SIZE / 2, top: center.y - WHEEL_SIZE / 2 }}
      >
        <ProjectWheel
          items={items}
          selection={interaction.selection}
          accents={accents}
          onActivate={(index) => {
            send({ type: 'select', index })
            send({ type: 'confirm' })
          }}
          onAddProject={() => runAction(ADD_PROJECT_ITEM_ID)}
          onAddExistingProject={() => runAction(ADD_EXISTING_PROJECT_ITEM_ID)}
        />
      </div>
    </div>
  )
}
