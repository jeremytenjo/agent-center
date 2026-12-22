import { KeyboardSensor, PointerSensor, PointerActivationConstraints } from '@dnd-kit/dom'

/** Keep ordinary clicks and scrolling distinct from deliberate drag gestures. */
export const dragDropSensors = [
  PointerSensor.configure({
    activationConstraints: (event) =>
      event.pointerType === 'touch'
        ? [new PointerActivationConstraints.Delay({ value: 200, tolerance: 5 })]
        : [new PointerActivationConstraints.Distance({ value: 5 })],
  }),
  KeyboardSensor,
]
