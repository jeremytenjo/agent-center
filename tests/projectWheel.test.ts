import assert from 'node:assert/strict'
import test from 'node:test'

import {
  acceleratorFromKeyEvent,
  acceleratorHoldModifiers,
  acceleratorLabels,
  parseAccelerator,
} from '../src/modules/projectWheel/core/shortcutAccelerator/shortcutAccelerator'
import {
  clampWheelCenter,
  WHEEL_DIMENSIONS,
  wheelWedges,
} from '../src/modules/projectWheel/core/wheelGeometry/wheelGeometry'
import {
  dominantColor,
  FALLBACK_ACCENT,
  normalizeAccent,
  projectAccent,
  rgbToHsl,
} from '../src/modules/projectWheel/core/accentColor/accentColor'
import {
  initialWheelInteraction,
  reduceWheelInteraction,
  type WheelEvent,
  type WheelInteraction,
} from '../src/modules/projectWheel/core/wheelInteraction/wheelInteraction'
import {
  pointerAngle,
  wedgeAtPoint,
} from '../src/modules/projectWheel/core/wedgeAtPoint/wedgeAtPoint'
import {
  WHEEL_CAPACITY,
  wheelItems,
} from '../src/modules/projectWheel/core/wheelItems/wheelItems'
import { type ProjectWheelProject } from '../src/modules/projectWheel/core/projectWheelTypes'

const close = (actual: number, expected: number, epsilon = 0.01): void =>
  assert.ok(
    Math.abs(actual - expected) < epsilon,
    `${actual} is not close to ${expected}`,
  )

const project = (index: number): ProjectWheelProject => ({
  id: `/projects/p${index}`,
  name: `Project ${index}`,
  windowState: 'closed',
  runningAgents: 0,
  needsAttention: false,
})

test('wedges split the wheel evenly for every count, starting at the top', () => {
  Array.from({ length: 8 }, (_, index) => index + 1).forEach((count) => {
    const { wedges } = wheelWedges({ count })
    assert.equal(wedges.length, count)
    const sweep = 360 / count
    wedges.forEach((wedge, index) => {
      close(wedge.midAngle, index * sweep)
      close(wedge.endAngle - wedge.startAngle, sweep)
      // Content sits halfway across the ring, on the wedge's own axis.
      const radius = (WHEEL_DIMENSIONS.innerRadius + WHEEL_DIMENSIONS.outerRadius) / 2
      close(Math.hypot(wedge.contentPoint.x, wedge.contentPoint.y), radius)
      close(
        pointerAngle({ point: wedge.contentPoint }).angle % 360,
        (index * sweep) % 360,
      )
    })
  })
  assert.deepEqual(wheelWedges({ count: 0 }).wedges, [])
})

test('every wedge gradient runs from its inner edge outward along its midpoint angle', () => {
  Array.from({ length: 8 }, (_, index) => index + 1).forEach((count) => {
    wheelWedges({ count }).wedges.forEach((wedge) => {
      const { x1, y1, x2, y2 } = wedge.gradient
      close(Math.hypot(x1, y1), WHEEL_DIMENSIONS.innerRadius)
      close(Math.hypot(x2, y2), WHEEL_DIMENSIONS.outerRadius)
      const length = Math.hypot(x2 - x1, y2 - y1)
      const radians = (wedge.midAngle * Math.PI) / 180
      close((x2 - x1) / length, Math.sin(radians), 0.001)
      close((y2 - y1) / length, -Math.cos(radians), 0.001)
    })
  })
  // Neighbouring wedges never share a gradient direction.
  const [first, second] = wheelWedges({ count: 6 }).wedges
  assert.notDeepEqual(first!.gradient, second!.gradient)
})

test('wedge paths leave a gap between neighbours and a single item becomes a ring', () => {
  const { wedges } = wheelWedges({ count: 4 })
  const start = wedges[0]!.path.match(/^M (-?[\d.]+) (-?[\d.]+)/)!
  // The first wedge's outer corner is pulled clockwise from its -45° edge by half the gap.
  const corner = { x: Number(start[1]), y: Number(start[2]) }
  const edge = { x: Math.sin((-45 * Math.PI) / 180), y: -Math.cos((-45 * Math.PI) / 180) }
  const offset = Math.abs(corner.x * edge.y - corner.y * edge.x)
  close(offset, WHEEL_DIMENSIONS.gap / 2, 0.01)
  const ring = wheelWedges({ count: 1 }).wedges[0]!.path
  assert.equal((ring.match(/A /g) ?? []).length, 4)
})

test('the wheel center follows the cursor but stays on screen', () => {
  assert.deepEqual(
    clampWheelCenter({ point: { x: 500, y: 400 }, width: 1440, height: 900, radius: 244 })
      .center,
    { x: 500, y: 400 },
  )
  assert.deepEqual(
    clampWheelCenter({ point: { x: 10, y: 890 }, width: 1440, height: 900, radius: 244 })
      .center,
    { x: 244, y: 656 },
  )
  assert.deepEqual(
    clampWheelCenter({ point: { x: 10, y: 10 }, width: 300, height: 300, radius: 244 })
      .center,
    { x: 150, y: 150 },
  )
  assert.deepEqual(
    clampWheelCenter({
      point: { x: 500, y: 10 },
      width: 1440,
      height: 900,
      radius: 244,
      topInset: 86,
    }).center,
    { x: 500, y: 330 },
  )
})

test('the pointer selects the wedge it points at, beyond the ring too', () => {
  const at = (x: number, y: number, count = 4) =>
    wedgeAtPoint({ point: { x, y }, count, deadZone: 60, previous: null }).index
  assert.equal(at(0, -150), 0)
  assert.equal(at(150, 0), 1)
  assert.equal(at(0, 150), 2)
  assert.equal(at(-150, 0), 3)
  assert.equal(at(0, -900), 0)
  assert.equal(at(-150, -151), 0)
  assert.equal(at(-150, -149), 3)
  assert.equal(at(0, -150, 0), null)
  Array.from({ length: 8 }, (_, index) => index + 1).forEach((count) => {
    wheelWedges({ count }).wedges.forEach((wedge) => {
      assert.equal(
        wedgeAtPoint({ point: wedge.contentPoint, count, deadZone: 60, previous: null })
          .index,
        wedge.index,
      )
    })
  })
})

test('the center dead zone selects nothing', () => {
  assert.equal(
    wedgeAtPoint({ point: { x: 0, y: -59 }, count: 6, deadZone: 60, previous: 2 }).index,
    null,
  )
  assert.equal(
    wedgeAtPoint({ point: { x: 0, y: -61 }, count: 6, deadZone: 60, previous: null })
      .index,
    0,
  )
})

test('hysteresis keeps the selection a few degrees past a wedge boundary', () => {
  // With four wedges the boundary between 0 and 1 is at 45°.
  const point = (angle: number) => ({
    x: 150 * Math.sin((angle * Math.PI) / 180),
    y: -150 * Math.cos((angle * Math.PI) / 180),
  })
  const select = (angle: number, previous: number | null) =>
    wedgeAtPoint({ point: point(angle), count: 4, deadZone: 60, previous }).index
  assert.equal(select(47, null), 1)
  assert.equal(select(47, 0), 0)
  assert.equal(select(50, 0), 1)
  assert.equal(select(43, 1), 1)
  assert.equal(select(-47, 0), 0)
  assert.equal(select(-50, 0), 3)
})

test('wheel items keep the project order and leave adding a project to the hub', () => {
  const projects = Array.from({ length: 5 }, (_, index) => project(index))
  const { items } = wheelItems({ projects })
  assert.deepEqual(
    items.map((item) => item.id),
    projects.map((item) => item.id),
  )
  // Agent activity and window state never reorder the wheel.
  const busy = projects.map((item, index) => ({
    ...item,
    runningAgents: 5 - index,
    windowState: index % 2 ? ('open' as const) : ('closed' as const),
  }))
  assert.deepEqual(
    wheelItems({ projects: busy }).items.map((item) => item.id),
    items.map((item) => item.id),
  )
  assert.deepEqual(wheelItems({ projects: [] }).items, [])
})

test('past capacity the last position becomes More projects', () => {
  const exact = Array.from({ length: WHEEL_CAPACITY }, (_, index) => project(index))
  assert.equal(wheelItems({ projects: exact }).items.length, WHEEL_CAPACITY)
  assert.ok(
    wheelItems({ projects: exact }).items.every((item) => item.kind === 'project'),
  )
  const many = Array.from({ length: 12 }, (_, index) => project(index))
  const { items } = wheelItems({ projects: many })
  assert.equal(items.length, WHEEL_CAPACITY)
  assert.deepEqual(
    items.slice(0, 7).map((item) => item.id),
    many.slice(0, 7).map((item) => item.id),
  )
  assert.deepEqual(items[7], { kind: 'more-projects', id: 'more-projects', hidden: 5 })
})

const pixels = (colors: [number, number, number, number][]): number[] => colors.flat()

test('the accent comes from the logo’s most prominent colour', () => {
  const purple: [number, number, number, number] = [124, 58, 237, 255]
  const white: [number, number, number, number] = [255, 255, 255, 255]
  const clear: [number, number, number, number] = [255, 0, 0, 0]
  const { color } = dominantColor({
    pixels: pixels([purple, purple, purple, white, white, clear, clear, clear]),
  })
  assert.deepEqual(color, { r: 124, g: 58, b: 237 })
  assert.equal(
    dominantColor({ pixels: pixels([white, [20, 20, 20, 255], [128, 128, 128, 255]]) })
      .color,
    null,
  )
  assert.equal(dominantColor({ pixels: pixels([clear, clear]) }).color, null)
})

test('accents are normalized for the dark wheel and fall back to the icon tone', () => {
  const dark = normalizeAccent({ color: { r: 40, g: 10, b: 90 } }).color
  const { hsl } = rgbToHsl({ color: dark })
  assert.ok(hsl.l >= 0.545 && hsl.l <= 0.705, `lightness ${hsl.l}`)
  assert.ok(hsl.s >= 0.44, `saturation ${hsl.s}`)
  const dull = rgbToHsl({
    color: normalizeAccent({ color: { r: 120, g: 110, b: 100 } }).color,
  })
  assert.ok(dull.hsl.s >= 0.44)
  assert.equal(projectAccent({ extracted: null }).accent, FALLBACK_ACCENT)
  assert.equal(projectAccent({ extracted: undefined }).accent, FALLBACK_ACCENT)
  assert.match(
    projectAccent({ extracted: { r: 14, g: 165, b: 233 } }).accent,
    /^rgb\(\d+ \d+ \d+\)$/,
  )
})

test('shortcuts are one key with any modifiers', () => {
  assert.deepEqual(parseAccelerator({ accelerator: 'Alt+Tab' }), {
    accelerator: 'Alt+Tab',
  })
  assert.deepEqual(parseAccelerator({ accelerator: 'shift+option+space' }), {
    accelerator: 'Alt+Shift+Space',
  })
  assert.deepEqual(parseAccelerator({ accelerator: 'CmdOrCtrl+Shift+p' }), {
    accelerator: 'CommandOrControl+Shift+P',
  })
  assert.deepEqual(parseAccelerator({ accelerator: 'f13' }), { accelerator: 'F13' })
  assert.deepEqual(parseAccelerator({ accelerator: 'Shift+a' }), {
    accelerator: 'Shift+A',
  })
  assert.equal(parseAccelerator({ accelerator: 'Alt+Alt+A' }).accelerator, null)
  assert.equal(parseAccelerator({ accelerator: 'Alt+Hyper+A' }).accelerator, null)
  assert.equal(parseAccelerator({ accelerator: 'Alt+Escape' }).accelerator, null)
  assert.equal(parseAccelerator({ accelerator: 'Alt+' }).accelerator, null)
})

test('the held modifiers come from the shortcut', () => {
  assert.deepEqual(
    acceleratorHoldModifiers({ accelerator: 'Shift+Space', platform: 'darwin' })
      .modifiers,
    ['shift'],
  )
  assert.deepEqual(
    acceleratorHoldModifiers({
      accelerator: 'CommandOrControl+Shift+K',
      platform: 'darwin',
    }).modifiers,
    ['meta', 'shift'],
  )
  assert.deepEqual(
    acceleratorHoldModifiers({ accelerator: 'CommandOrControl+K', platform: 'linux' })
      .modifiers,
    ['control'],
  )
  assert.deepEqual(
    acceleratorHoldModifiers({ accelerator: 'F13', platform: 'darwin' }).modifiers,
    [],
  )
})

test('a recorded key press becomes a shortcut, using the physical key', () => {
  const press = (
    code: string,
    flags: Partial<Record<'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', boolean>>,
  ) =>
    acceleratorFromKeyEvent({
      code,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      ...flags,
    })
  assert.deepEqual(press('Tab', { altKey: true }), { accelerator: 'Alt+Tab' })
  assert.deepEqual(press('KeyP', { metaKey: true, shiftKey: true }), {
    accelerator: 'Command+Shift+P',
  })
  assert.deepEqual(press('Backquote', { ctrlKey: true }), { accelerator: 'Control+`' })
  assert.deepEqual(press('AltLeft', { altKey: true }), { accelerator: null })
  assert.deepEqual(press('KeyA', {}), { accelerator: 'A' })
  assert.deepEqual(press('F13', { shiftKey: true }), { accelerator: 'Shift+F13' })
  assert.deepEqual(acceleratorLabels({ accelerator: 'Alt+Tab', isMac: true }).labels, [
    'Option',
    'Tab',
  ])
})

const run = (events: WheelEvent[], count = 4): WheelInteraction =>
  events.reduce(
    (state, event) =>
      reduceWheelInteraction({ state, event, count, deadZone: WHEEL_DIMENSIONS.deadZone })
        .state,
    initialWheelInteraction().state,
  )

test('hovering highlights a wedge without opening it; a click opens it', () => {
  const hovered = run([
    { type: 'pointer', point: { x: 0, y: -10 }, modifiersHeld: true },
    { type: 'pointer', point: { x: 150, y: 0 }, modifiersHeld: true },
  ])
  assert.equal(hovered.selection, 1)
  assert.equal(hovered.action, null)
  assert.deepEqual(
    run([
      { type: 'pointer', point: { x: 150, y: 0 }, modifiersHeld: true },
      { type: 'confirm' },
    ]).action,
    { kind: 'activate', index: 1 },
  )
  // A click on a wedge selects it and confirms in one go.
  assert.deepEqual(run([{ type: 'select', index: 3 }, { type: 'confirm' }]).action, {
    kind: 'activate',
    index: 3,
  })
})

test('the dead zone clears the highlight, and confirming nothing opens nothing', () => {
  const center = run([
    { type: 'pointer', point: { x: 150, y: 0 }, modifiersHeld: true },
    { type: 'pointer', point: { x: 5, y: 5 }, modifiersHeld: true },
    { type: 'confirm' },
  ])
  assert.equal(center.selection, null)
  assert.equal(center.action, null)
})

test('letting go of the shortcut closes the wheel without opening anything', () => {
  const released = run([
    { type: 'pointer', point: { x: 150, y: 0 }, modifiersHeld: true },
    { type: 'release' },
    { type: 'confirm' },
  ])
  assert.deepEqual(released.action, { kind: 'dismiss' })
  // A pointer event that shows the modifiers up stands in for a missed release.
  assert.deepEqual(
    run([{ type: 'pointer', point: { x: 150, y: 0 }, modifiersHeld: false }]).action,
    { kind: 'dismiss' },
  )
  // With nothing to hold, the wheel stays open for a click.
  const unheld = run([{ type: 'pointer', point: { x: 150, y: 0 }, modifiersHeld: null }])
  assert.equal(unheld.action, null)
  assert.equal(unheld.selection, 1)
})

test('Escape dismisses, and a finished wheel ignores later input', () => {
  const dismissed = run([
    { type: 'pointer', point: { x: 150, y: 0 }, modifiersHeld: true },
    { type: 'cancel' },
    { type: 'confirm' },
  ])
  assert.deepEqual(dismissed.action, { kind: 'dismiss' })
})

test('the keyboard and the repeated shortcut move the highlight around the wheel', () => {
  assert.equal(run([{ type: 'cycle', step: 1 }]).selection, 0)
  assert.equal(run([{ type: 'cycle', step: -1 }]).selection, 3)
  assert.equal(
    run([
      { type: 'cycle', step: 1 },
      { type: 'cycle', step: -1 },
      { type: 'cycle', step: -1 },
    ]).selection,
    2,
  )
  assert.equal(run([{ type: 'select', index: 9 }]).selection, null)
  const cycled = run([
    { type: 'cycle', step: 1 },
    { type: 'cycle', step: 1 },
  ])
  assert.equal(cycled.action, null)
  assert.deepEqual(run([{ type: 'cycle', step: 1 }, { type: 'confirm' }]).action, {
    kind: 'activate',
    index: 0,
  })
})
