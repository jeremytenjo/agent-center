import { useEffect, type RefObject } from 'react'

import {
  ADD_EXISTING_PROJECT_ITEM_ID,
  ADD_PROJECT_ITEM_ID,
  WHEEL_GLOBAL_ACTIONS,
  type HoldModifier,
} from '../../../core/projectWheelTypes'
import type { WheelStackEvent } from '../../../core/wheelStack/wheelStack'

const MODIFIER_KEYS: Record<string, HoldModifier> = {
  Alt: 'alt',
  Meta: 'meta',
  Control: 'control',
  Shift: 'shift',
}

/**
 * The wheel's keys: Tab and the arrows cycle, Enter or a number opens, N and O
 * add projects, the page keys open pages, Escape cancels, and letting go of a
 * held modifier releases the wheel.
 */
export function useWheelKeys(props: {
  live: RefObject<{ phase: string; holdModifiers: HoldModifier[] }>
  send: (event: WheelStackEvent) => void
  runAction: (itemId: string) => void
}) {
  useEffect(() => {
    const keyDown = (event: KeyboardEvent): void => {
      if (props.live.current.phase === 'hidden' || props.live.current.phase === 'closing')
        return
      const digit = /^Digit([1-8])$/.exec(event.code)
      const globalAction = WHEEL_GLOBAL_ACTIONS.find(
        (action) => action.key === event.code,
      )
      if (event.key === 'Escape') props.send({ type: 'cancel' })
      else if (event.key === 'Tab')
        props.send({ type: 'cycle', step: event.shiftKey ? -1 : 1 })
      else if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
        props.send({ type: 'cycle', step: 1 })
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
        props.send({ type: 'cycle', step: -1 })
      // Space stays out: it is part of the default shortcut.
      else if (event.key === 'Enter') props.send({ type: 'confirm' })
      else if (event.code === 'KeyN') props.runAction(ADD_PROJECT_ITEM_ID)
      else if (event.code === 'KeyO') props.runAction(ADD_EXISTING_PROJECT_ITEM_ID)
      else if (globalAction) props.runAction(globalAction.id)
      else if (digit) {
        props.send({ type: 'select', index: Number(digit[1]) - 1 })
        props.send({ type: 'confirm' })
      } else return
      event.preventDefault()
    }
    const keyUp = (event: KeyboardEvent): void => {
      if (props.live.current.phase === 'hidden' || props.live.current.phase === 'closing')
        return
      const modifier = MODIFIER_KEYS[event.key]
      if (modifier && props.live.current.holdModifiers.includes(modifier))
        props.send({ type: 'release' })
    }
    window.addEventListener('keydown', keyDown)
    window.addEventListener('keyup', keyUp)
    return () => {
      window.removeEventListener('keydown', keyDown)
      window.removeEventListener('keyup', keyUp)
    }
  }, [])
}
