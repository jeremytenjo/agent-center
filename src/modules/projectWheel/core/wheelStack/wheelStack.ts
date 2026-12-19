import type { Point } from '../projectWheelTypes'
import { clampWheelCenter, polarPoint } from '../wheelGeometry/wheelGeometry'
import { reduceWheelInteraction } from '../wheelInteraction/wheelInteraction'

/**
 * How far apart a wheel and the wheel its More projects opens are, as a share
 * of the wheel's diameter: the new wheel overlaps only the outer edge.
 */
export const CHILD_WHEEL_DISTANCE = 0.88

/** What the stack needs to know about each wheel the projects fill. */
export type WheelPageShape = { count: number; moreIndex: number | null }

/**
 * The open wheels. Hovering a wheel's More projects opens the next wheel, and
 * opened wheels stay open until the whole stack closes.
 */
export type WheelStack = {
  /** How many wheels are open, at least one. */
  depth: number
  /** The wheel the selection belongs to. */
  active: number
  selection: number | null
  action: WheelStackAction | null
}

export type WheelStackAction =
  | { kind: 'activate'; wheel: number; index: number }
  | { kind: 'dismiss' }

export type WheelStackEvent =
  /**
   * `wheel` is the wheel under the pointer, or null outside every wheel, where
   * the newest wheel takes the pointer's direction. `point` is relative to
   * that wheel's center.
   */
  | { type: 'pointer'; wheel: number | null; point: Point; modifiersHeld: boolean | null }
  | { type: 'release' }
  /** Moves through every open wheel's positions in order. */
  | { type: 'cycle'; step: 1 | -1 }
  /** Selects a position in `wheel`, the newest wheel by default. */
  | { type: 'select'; index: number; wheel?: number }
  | { type: 'confirm' }
  | { type: 'cancel' }

export function initialWheelStack(): { state: WheelStack } {
  return { state: { depth: 1, active: 0, selection: null, action: null } }
}

/** Selecting the newest wheel's More projects opens the next wheel. */
function openNext(props: { state: WheelStack; pages: WheelPageShape[] }): WheelStack {
  const { state, pages } = props
  const page = pages[state.active]
  if (
    page &&
    state.active === state.depth - 1 &&
    state.selection !== null &&
    state.selection === page.moreIndex &&
    state.depth < pages.length
  )
    return { ...state, depth: state.depth + 1 }
  return state
}

/**
 * One wheel's rules (`reduceWheelInteraction`) applied to the wheel being
 * pointed at, plus opening the next wheel from More projects. Nothing opens a
 * project until the person confirms it.
 */
export function reduceWheelStack(props: {
  state: WheelStack
  event: WheelStackEvent
  pages: WheelPageShape[]
  deadZone: number
}): { state: WheelStack } {
  const { state, event, pages, deadZone } = props
  if (state.action) return { state }
  const newest = state.depth - 1
  switch (event.type) {
    case 'pointer': {
      if (event.modifiersHeld === false)
        return { state: { ...state, action: { kind: 'dismiss' } } }
      const wheel = Math.min(event.wheel ?? newest, newest)
      const { state: next } = reduceWheelInteraction({
        state: {
          selection: wheel === state.active ? state.selection : null,
          action: null,
        },
        event: {
          type: 'pointer',
          point: event.point,
          modifiersHeld: event.modifiersHeld,
        },
        count: pages[wheel]?.count ?? 0,
        deadZone,
      })
      return {
        state: openNext({
          state: { ...state, active: wheel, selection: next.selection },
          pages,
        }),
      }
    }
    case 'cycle': {
      const positions = pages
        .slice(0, state.depth)
        .flatMap((page, wheel) =>
          Array.from({ length: page.count }, (_, index) => ({ wheel, index })),
        )
      if (positions.length === 0) return { state }
      const current =
        state.selection === null
          ? event.step === 1
            ? -1
            : 0
          : positions.findIndex(
              (position) =>
                position.wheel === state.active && position.index === state.selection,
            )
      const target =
        positions[
          (((current + event.step) % positions.length) + positions.length) %
            positions.length
        ]!
      return {
        state: openNext({
          state: { ...state, active: target.wheel, selection: target.index },
          pages,
        }),
      }
    }
    case 'select': {
      const wheel = event.wheel ?? newest
      if (wheel < 0 || wheel > newest) return { state }
      if (event.index < 0 || event.index >= (pages[wheel]?.count ?? 0)) return { state }
      return {
        state: openNext({
          state: { ...state, active: wheel, selection: event.index },
          pages,
        }),
      }
    }
    case 'confirm':
      return {
        state:
          state.selection === null
            ? state
            : {
                ...state,
                action: { kind: 'activate', wheel: state.active, index: state.selection },
              },
      }
    case 'release':
    case 'cancel':
      return { state: { ...state, action: { kind: 'dismiss' } } }
  }
}

/** Directions tried, relative to More projects, when that one runs off screen. */
const FALLBACK_TURNS = [0, 45, -45, 90, -90, 135, -135, 180]

/**
 * Where each open wheel sits. The first is centered on the cursor; each next
 * wheel sits beyond the previous wheel's More projects, in the direction that
 * wedge points, kept on screen. When the screen edge would push it back onto
 * the open wheels, the nearest direction that keeps it clear wins, or the one
 * that overlaps them least.
 */
export function stackCenters(props: {
  first: Point
  pages: WheelPageShape[]
  depth: number
  radius: number
  width: number
  height: number
}): { centers: Point[] } {
  const centers: Point[] = [props.first]
  const distance = props.radius * 2 * CHILD_WHEEL_DISTANCE
  for (let wheel = 1; wheel < props.depth; wheel++) {
    const previous = centers[wheel - 1]!
    const page = props.pages[wheel - 1]
    const angle =
      page && page.moreIndex !== null && page.count > 0
        ? (page.moreIndex * 360) / page.count
        : 0
    let best: { center: Point; clearance: number } | null = null
    for (const turn of FALLBACK_TURNS) {
      const offset = polarPoint({ angle: angle + turn, radius: distance }).point
      const { center } = clampWheelCenter({
        point: { x: previous.x + offset.x, y: previous.y + offset.y },
        width: props.width,
        height: props.height,
        radius: props.radius,
      })
      const clearance = Math.min(
        ...centers.map((other) => Math.hypot(center.x - other.x, center.y - other.y)),
      )
      if (!best || clearance > best.clearance + 0.5) best = { center, clearance }
      if (clearance >= distance - 0.5) break
    }
    centers.push(best!.center)
  }
  return { centers }
}

/** The newest open wheel under `point`, or null outside every wheel. */
export function wheelAtPoint(props: { point: Point; centers: Point[]; radius: number }): {
  wheel: number | null
} {
  for (let wheel = props.centers.length - 1; wheel >= 0; wheel--) {
    const center = props.centers[wheel]!
    if (Math.hypot(props.point.x - center.x, props.point.y - center.y) <= props.radius)
      return { wheel }
  }
  return { wheel: null }
}
