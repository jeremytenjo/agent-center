import type { Point } from '../projectWheelTypes'
import { wedgeAtPoint } from '../wedgeAtPoint/wedgeAtPoint'

/**
 * `unknown` until an input event shows whether the shortcut's modifiers are
 * still down. `held` releases into a selection; `toggle` waits for a click,
 * Enter or Escape, which is also where a quick tap of the shortcut lands.
 */
export type HoldState = 'unknown' | 'held' | 'toggle'

export type WheelAction = { kind: 'activate'; index: number } | { kind: 'dismiss' }

export type WheelInteraction = {
  selection: number | null
  hold: HoldState
  /** Set once the wheel is done; later events change nothing. */
  action: WheelAction | null
}

export type WheelEvent =
  /** `point` is relative to the wheel's center. */
  | { type: 'pointer'; point: Point; modifiersHeld: boolean }
  | { type: 'modifiers-held' }
  | { type: 'modifier-released' }
  | { type: 'cycle'; step: 1 | -1 }
  | { type: 'select'; index: number }
  | { type: 'confirm' }
  | { type: 'cancel' }

export function initialWheelInteraction(): { state: WheelInteraction } {
  return { state: { selection: null, hold: 'unknown', action: null } }
}

/** Letting go selects the wedge under the pointer; with none it stays open. */
function release(state: WheelInteraction): WheelInteraction {
  if (state.selection === null) return { ...state, hold: 'toggle' }
  return { ...state, action: { kind: 'activate', index: state.selection } }
}

export function reduceWheelInteraction(props: {
  state: WheelInteraction
  event: WheelEvent
  count: number
  deadZone: number
}): { state: WheelInteraction } {
  const { state, event } = props
  if (state.action) return { state }
  switch (event.type) {
    case 'pointer': {
      // The release is judged on the selection before this move, so a pointer
      // that arrives after a quick tap never selects on its own.
      if (!event.modifiersHeld && state.hold === 'held') return { state: release(state) }
      const hold: HoldState =
        state.hold === 'unknown' ? (event.modifiersHeld ? 'held' : 'toggle') : state.hold
      const { index } = wedgeAtPoint({
        point: event.point,
        count: props.count,
        deadZone: props.deadZone,
        previous: state.selection,
      })
      return { state: { ...state, hold, selection: index } }
    }
    case 'modifiers-held':
      return { state: state.hold === 'unknown' ? { ...state, hold: 'held' } : state }
    case 'modifier-released':
      return { state: state.hold === 'toggle' ? state : release(state) }
    case 'cycle': {
      if (props.count <= 0) return { state }
      const from = state.selection ?? (event.step === 1 ? -1 : 0)
      return {
        state: {
          ...state,
          selection: (((from + event.step) % props.count) + props.count) % props.count,
        },
      }
    }
    case 'select':
      return {
        state:
          event.index >= 0 && event.index < props.count
            ? { ...state, selection: event.index }
            : state,
      }
    case 'confirm':
      return {
        state:
          state.selection === null
            ? state
            : { ...state, action: { kind: 'activate', index: state.selection } },
      }
    case 'cancel':
      return { state: { ...state, action: { kind: 'dismiss' } } }
  }
}
