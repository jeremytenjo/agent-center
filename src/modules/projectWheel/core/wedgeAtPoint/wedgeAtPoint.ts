import type { Point } from "../projectWheelTypes";

/** Degrees beyond a wedge's edge the pointer may drift before the selection moves on. */
export const SELECTION_HYSTERESIS = 4;

/** The pointer's direction from the center: 0 degrees at the top, clockwise. */
export function pointerAngle(props: { point: Point }): { angle: number } {
  const degrees = (Math.atan2(props.point.x, -props.point.y) * 180) / Math.PI;
  return { angle: (degrees + 360) % 360 };
}

function angularDistance(props: { from: number; to: number }): number {
  const difference = Math.abs(props.from - props.to) % 360;
  return difference > 180 ? 360 - difference : difference;
}

/**
 * The wedge the pointer points at, relative to the wheel's center. The center
 * dead zone selects nothing; outside the wheel the direction still counts, so a
 * quick flick selects. Near an edge the previous wedge stays selected until the
 * pointer is `hysteresis` degrees past it, which stops flicker on the boundary.
 */
export function wedgeAtPoint(props: {
  point: Point;
  count: number;
  deadZone: number;
  previous: number | null;
  hysteresis?: number;
}): { index: number | null } {
  if (props.count <= 0) return { index: null };
  if (Math.hypot(props.point.x, props.point.y) < props.deadZone)
    return { index: null };
  const sweep = 360 / props.count;
  const { angle } = pointerAngle({ point: props.point });
  const hysteresis = props.hysteresis ?? SELECTION_HYSTERESIS;
  if (
    props.previous !== null &&
    props.previous >= 0 &&
    props.previous < props.count &&
    angularDistance({ from: angle, to: props.previous * sweep }) <=
      sweep / 2 + hysteresis
  )
    return { index: props.previous };
  return {
    index: Math.floor(((angle + sweep / 2) % 360) / sweep) % props.count,
  };
}
