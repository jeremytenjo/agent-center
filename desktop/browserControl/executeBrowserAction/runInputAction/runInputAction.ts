import type { BrowserControlView } from '../../browserControlTypes'
import type { TabDebugger } from '../../createTabDebugger/createTabDebugger'
import {
  clickAt,
  moveMouse,
  insertText,
  pressKey,
  wheelAt,
  dragBetween,
} from '../utils/dispatchInput/dispatchInput'
import {
  clickElement,
  typeInto,
  READ_CHECKED,
  SELECT_OPTIONS,
} from '../utils/domInput/domInput'
import {
  resolveElementPoint,
  resolveBackendNodeId,
  callOnNode,
} from '../utils/resolveElement/resolveElement'
import {
  readButton,
  readNumber,
  readString,
  readElement,
  MAX_FORM_FIELDS,
} from '../browserActionArgs/browserActionArgs'

/** Mouse, keyboard and form input on the page. */
export async function runInputAction(props: {
  action: string
  payload: Record<string, unknown>
  tabId: string
  view: BrowserControlView
  tab: TabDebugger
}): Promise<Record<string, unknown> | null> {
  const payload = props.payload

  if (props.action === 'click') {
    const button = readButton({ value: payload.button })
    const clickCount = Math.min(
      Math.max(readNumber({ value: payload.clickCount }) ?? 1, 1),
      3,
    )
    if (!readString({ value: payload.ref }) && !readString({ value: payload.selector })) {
      const x = readNumber({ value: payload.x })
      const y = readNumber({ value: payload.y })
      if (x === undefined || y === undefined)
        throw new Error(
          'Provide an element ref from browser_snapshot, or x and y coordinates.',
        )
      await clickAt({ tab: props.tab, x, y, button, clickCount })
      return { x, y }
    }
    const element = await readElement({ tab: props.tab, payload })
    return clickElement({ tab: props.tab, element, button, clickCount })
  }
  if (props.action === 'hover') {
    const element = await readElement({ tab: props.tab, payload })
    const point = await resolveElementPoint({
      tab: props.tab,
      backendNodeId: element.backendNodeId,
      label: element.label,
    })
    await moveMouse({ tab: props.tab, x: point.x, y: point.y })
    return point
  }
  if (props.action === 'type') {
    const text = typeof payload.text === 'string' ? payload.text : ''
    const hasTarget = Boolean(
      readString({ value: payload.ref }) ?? readString({ value: payload.selector }),
    )
    if (hasTarget) {
      const element = await readElement({ tab: props.tab, payload })
      await typeInto({ tab: props.tab, element, text, clear: payload.clear === true })
    } else if (text) await insertText({ tab: props.tab, text })
    if (payload.submit === true) await pressKey({ tab: props.tab, key: 'Enter' })
    return { typedLength: text.length, submitted: payload.submit === true }
  }
  if (props.action === 'fill_form') {
    const fields = Array.isArray(payload.fields)
      ? payload.fields.slice(0, MAX_FORM_FIELDS)
      : []
    if (!fields.length) throw new Error('fields is required.')
    const filled = await fields.reduce<Promise<{ ref: string; kind: string }[]>>(
      (previous, raw) =>
        previous.then(async (done) => {
          const field = (raw ?? {}) as Record<string, unknown>
          const ref = readString({ value: field.ref })
          if (!ref) throw new Error('Every field needs a ref from browser_snapshot.')
          const element = await resolveBackendNodeId({ tab: props.tab, ref })
          const kind = readString({ value: field.type }) ?? 'textbox'
          if (kind === 'checkbox' || kind === 'radio') {
            const wanted = field.value === true || field.value === 'true'
            const checked = await callOnNode({
              tab: props.tab,
              backendNodeId: element.backendNodeId,
              label: element.label,
              functionDeclaration: READ_CHECKED,
            })
            if (checked !== wanted)
              await clickElement({
                tab: props.tab,
                element,
                button: 'left',
                clickCount: 1,
              })
          } else if (kind === 'combobox' || kind === 'select') {
            await callOnNode({
              tab: props.tab,
              backendNodeId: element.backendNodeId,
              label: element.label,
              functionDeclaration: SELECT_OPTIONS,
              args: [[String(field.value ?? '')]],
            })
          } else {
            await typeInto({
              tab: props.tab,
              element,
              text: String(field.value ?? ''),
              clear: true,
            })
          }
          return [...done, { ref, kind }]
        }),
      Promise.resolve([]),
    )
    return { filled }
  }
  if (props.action === 'select_option') {
    const values = (
      Array.isArray(payload.values) ? payload.values : [payload.value]
    ).filter((value): value is string => typeof value === 'string')
    if (!values.length) throw new Error('values is required.')
    const element = await readElement({ tab: props.tab, payload })
    const selected = await callOnNode({
      tab: props.tab,
      backendNodeId: element.backendNodeId,
      label: element.label,
      functionDeclaration: SELECT_OPTIONS,
      args: [values],
    })
    return { selected }
  }
  if (props.action === 'press_key') {
    const key = readString({ value: payload.key })
    if (!key) throw new Error('key is required.')
    const modifiers = Array.isArray(payload.modifiers)
      ? payload.modifiers.filter((item): item is string => typeof item === 'string')
      : undefined
    return pressKey({ tab: props.tab, key, ...(modifiers?.length ? { modifiers } : {}) })
  }
  if (props.action === 'scroll' || props.action === 'mouse_wheel') {
    const bounds = props.view.getBounds()
    const x =
      readNumber({ value: payload.x }) ??
      Math.max(1, Math.round((bounds.width || 800) / 2))
    const y =
      readNumber({ value: payload.y }) ??
      Math.max(1, Math.round((bounds.height || 600) / 2))
    const deltaX = readNumber({ value: payload.deltaX }) ?? 0
    const deltaY = readNumber({ value: payload.deltaY }) ?? 400
    await wheelAt({ tab: props.tab, x, y, deltaX, deltaY })
    return { x, y, deltaX, deltaY }
  }
  if (props.action === 'mouse_move_xy' || props.action === 'mouse_click_xy') {
    const x = readNumber({ value: payload.x })
    const y = readNumber({ value: payload.y })
    if (x === undefined || y === undefined) throw new Error('x and y are required.')
    if (props.action === 'mouse_move_xy') await moveMouse({ tab: props.tab, x, y })
    else
      await clickAt({
        tab: props.tab,
        x,
        y,
        button: readButton({ value: payload.button }),
        clickCount: Math.min(
          Math.max(readNumber({ value: payload.clickCount }) ?? 1, 1),
          3,
        ),
      })
    return { x, y }
  }
  if (props.action === 'mouse_drag_xy') {
    const startX = readNumber({ value: payload.startX })
    const startY = readNumber({ value: payload.startY })
    const endX = readNumber({ value: payload.endX })
    const endY = readNumber({ value: payload.endY })
    if ([startX, startY, endX, endY].some((value) => value === undefined))
      throw new Error('startX, startY, endX, and endY are required.')
    await dragBetween({
      tab: props.tab,
      startX: startX!,
      startY: startY!,
      endX: endX!,
      endY: endY!,
    })
    return { startX, startY, endX, endY }
  }
  return null
}
