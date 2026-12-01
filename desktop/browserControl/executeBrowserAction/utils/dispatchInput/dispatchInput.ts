import type { TabDebugger } from '../../../createTabDebugger/createTabDebugger'
import { resolveKeyDefinition } from '../../../resolveKeyDefinition/resolveKeyDefinition'

export type MouseButton = 'left' | 'right' | 'middle'

const BUTTON_BITS: Record<MouseButton, number> = { left: 1, right: 2, middle: 4 }

export async function moveMouse(props: {
  tab: TabDebugger
  x: number
  y: number
}): Promise<void> {
  await props.tab.send({
    method: 'Input.dispatchMouseEvent',
    params: { type: 'mouseMoved', x: props.x, y: props.y, button: 'none' },
  })
}

export async function pressMouse(props: {
  tab: TabDebugger
  x: number
  y: number
  button: MouseButton
  type: 'mousePressed' | 'mouseReleased'
  clickCount: number
}): Promise<void> {
  await props.tab.send({
    method: 'Input.dispatchMouseEvent',
    params: {
      type: props.type,
      x: props.x,
      y: props.y,
      button: props.button,
      buttons: props.type === 'mousePressed' ? BUTTON_BITS[props.button] : 0,
      clickCount: props.clickCount,
    },
  })
}

/** A real click: the pointer moves there, then each press and release of a single, double, or triple click. */
export async function clickAt(props: {
  tab: TabDebugger
  x: number
  y: number
  button: MouseButton
  clickCount: number
}): Promise<void> {
  await moveMouse({ tab: props.tab, x: props.x, y: props.y })
  await Array.from({ length: props.clickCount }, (_, index) => index + 1).reduce(
    (previous, count) =>
      previous.then(async () => {
        await pressMouse({
          tab: props.tab,
          x: props.x,
          y: props.y,
          button: props.button,
          type: 'mousePressed',
          clickCount: count,
        })
        await pressMouse({
          tab: props.tab,
          x: props.x,
          y: props.y,
          button: props.button,
          type: 'mouseReleased',
          clickCount: count,
        })
      }),
    Promise.resolve(),
  )
}

export async function dragBetween(props: {
  tab: TabDebugger
  startX: number
  startY: number
  endX: number
  endY: number
}): Promise<void> {
  const steps = 12
  await moveMouse({ tab: props.tab, x: props.startX, y: props.startY })
  await pressMouse({
    tab: props.tab,
    x: props.startX,
    y: props.startY,
    button: 'left',
    type: 'mousePressed',
    clickCount: 1,
  })
  await Array.from({ length: steps }, (_, index) => (index + 1) / steps).reduce(
    (previous, fraction) =>
      previous.then(() =>
        props.tab
          .send({
            method: 'Input.dispatchMouseEvent',
            params: {
              type: 'mouseMoved',
              x: Math.round(props.startX + (props.endX - props.startX) * fraction),
              y: Math.round(props.startY + (props.endY - props.startY) * fraction),
              button: 'left',
              buttons: 1,
            },
          })
          .then(() => undefined),
      ),
    Promise.resolve(),
  )
  await pressMouse({
    tab: props.tab,
    x: props.endX,
    y: props.endY,
    button: 'left',
    type: 'mouseReleased',
    clickCount: 1,
  })
}

export async function wheelAt(props: {
  tab: TabDebugger
  x: number
  y: number
  deltaX: number
  deltaY: number
}): Promise<void> {
  await props.tab.send({
    method: 'Input.dispatchMouseEvent',
    params: {
      type: 'mouseWheel',
      x: props.x,
      y: props.y,
      deltaX: props.deltaX,
      deltaY: props.deltaY,
    },
  })
}

/** Presses and releases one key or combination, such as "Enter", "Shift+Tab", or "Meta+a". */
export async function pressKey(props: {
  tab: TabDebugger
  key: string
  modifiers?: string[]
}): Promise<{ key: string }> {
  const { definition } = resolveKeyDefinition({
    key: props.key,
    ...(props.modifiers ? { modifiers: props.modifiers } : {}),
  })
  const shared = {
    key: definition.key,
    code: definition.code,
    windowsVirtualKeyCode: definition.keyCode,
    nativeVirtualKeyCode: definition.keyCode,
    modifiers: definition.modifiers,
  }
  await props.tab.send({
    method: 'Input.dispatchKeyEvent',
    params: {
      ...shared,
      type: definition.text ? 'keyDown' : 'rawKeyDown',
      ...(definition.text
        ? { text: definition.text, unmodifiedText: definition.text }
        : {}),
      ...(definition.commands.length ? { commands: definition.commands } : {}),
    },
  })
  await props.tab.send({
    method: 'Input.dispatchKeyEvent',
    params: { ...shared, type: 'keyUp' },
  })
  return { key: definition.key }
}

export async function insertText(props: {
  tab: TabDebugger
  text: string
}): Promise<void> {
  await props.tab.send({ method: 'Input.insertText', params: { text: props.text } })
}
