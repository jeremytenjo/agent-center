import type { Point } from "../projectWheelTypes";
import { wedgeAtPoint } from "../wedgeAtPoint/wedgeAtPoint";

export type WheelAction =
  { kind: "activate"; index: number } | { kind: "dismiss" };

export type WheelInteraction = {
  /** The highlighted wedge; it follows the pointer and the arrow keys. */
  selection: number | null;
  /** Set once the wheel is done; later events change nothing. */
  action: WheelAction | null;
};

export type WheelEvent =
  /**
   * `point` is relative to the wheel's center. `modifiersHeld` is whether the
   * shortcut's modifiers are down, or null when the shortcut has none to hold.
   */
  | { type: "pointer"; point: Point; modifiersHeld: boolean | null }
  /** The person let go of a modifier of the shortcut. */
  | { type: "release" }
  | { type: "cycle"; step: 1 | -1 }
  | { type: "select"; index: number }
  | { type: "confirm" }
  | { type: "cancel" };

export function initialWheelInteraction(): { state: WheelInteraction } {
  return { state: { selection: null, action: null } };
}

/**
 * Pointing and the keyboard only highlight a wedge. Nothing opens until the
 * person confirms it (a click, Enter or a number key). Letting go of the
 * shortcut, or Escape, dismisses.
 */
export function reduceWheelInteraction(props: {
  state: WheelInteraction;
  event: WheelEvent;
  count: number;
  deadZone: number;
}): { state: WheelInteraction } {
  const { state, event } = props;
  if (state.action) return { state };
  switch (event.type) {
    case "pointer":
      // A pointer event that shows the modifiers up means a missed release.
      if (event.modifiersHeld === false)
        return { state: { ...state, action: { kind: "dismiss" } } };
      return {
        state: {
          ...state,
          selection: wedgeAtPoint({
            point: event.point,
            count: props.count,
            deadZone: props.deadZone,
            previous: state.selection,
          }).index,
        },
      };
    case "cycle": {
      if (props.count <= 0) return { state };
      const from = state.selection ?? (event.step === 1 ? -1 : 0);
      return {
        state: {
          ...state,
          selection:
            (((from + event.step) % props.count) + props.count) % props.count,
        },
      };
    }
    case "select":
      return {
        state:
          event.index >= 0 && event.index < props.count
            ? { ...state, selection: event.index }
            : state,
      };
    case "confirm":
      return {
        state:
          state.selection === null
            ? state
            : {
                ...state,
                action: { kind: "activate", index: state.selection },
              },
      };
    case "release":
    case "cancel":
      return { state: { ...state, action: { kind: "dismiss" } } };
  }
}
