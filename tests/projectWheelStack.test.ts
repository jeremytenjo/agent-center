import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CHILD_WHEEL_DISTANCE,
  initialWheelStack,
  reduceWheelStack,
  stackCenters,
  wheelAtPoint,
  type WheelPageShape,
  type WheelStack,
  type WheelStackEvent,
} from '../src/modules/projectWheel/core/wheelStack/wheelStack'
import {
  WHEEL_CAPACITY,
  wheelPages,
} from '../src/modules/projectWheel/core/wheelItems/wheelItems'
import { WHEEL_DIMENSIONS } from '../src/modules/projectWheel/core/wheelGeometry/wheelGeometry'
import { type ProjectWheelProject } from '../src/modules/projectWheel/core/projectWheelTypes'

const project = (index: number): ProjectWheelProject => ({
  id: `/projects/p${index}`,
  name: `Project ${index}`,
  windowState: 'closed',
  runningAgents: 0,
  needsAttention: false,
})
const projects = (count: number) => Array.from({ length: count }, (_, i) => project(i))

const shapesOf = (count: number): WheelPageShape[] =>
  wheelPages({ projects: projects(count) }).pages.map((items) => {
    const more = items.findIndex((item) => item.kind === 'more-projects')
    return { count: items.length, moreIndex: more < 0 ? null : more }
  })

const run = (pages: WheelPageShape[], events: WheelStackEvent[]): WheelStack =>
  events.reduce(
    (state, event) =>
      reduceWheelStack({ state, event, pages, deadZone: WHEEL_DIMENSIONS.deadZone })
        .state,
    initialWheelStack().state,
  )

/** A point in the direction of position `index` of `count`, relative to its wheel. */
const toward = (index: number, count: number) => {
  const radians = ((index * 360) / count) * (Math.PI / 180)
  return { x: 150 * Math.sin(radians), y: -150 * Math.cos(radians) }
}
const pointAt = (
  wheel: number | null,
  index: number,
  count: number,
): WheelStackEvent => ({
  type: 'pointer',
  wheel,
  point: toward(index, count),
  modifiersHeld: true,
})

test('each More projects leads to a wheel of the projects that did not fit', () => {
  const { pages } = wheelPages({ projects: projects(20) })
  assert.deepEqual(
    pages.map((items) => items.length),
    [WHEEL_CAPACITY, WHEEL_CAPACITY, 6],
  )
  const ids = pages.flatMap((items) =>
    items.filter((item) => item.kind === 'project').map((item) => item.id),
  )
  assert.deepEqual(
    ids,
    projects(20).map((item) => item.id),
    'every project appears once, in order',
  )
  assert.deepEqual(pages[0]![7], {
    kind: 'more-projects',
    id: 'more-projects',
    hidden: 13,
  })
  assert.deepEqual(pages[1]![7], {
    kind: 'more-projects',
    id: 'more-projects',
    hidden: 6,
  })
  assert.ok(pages[2]!.every((item) => item.kind === 'project'))
  assert.equal(wheelPages({ projects: projects(8) }).pages.length, 1)
  assert.deepEqual(wheelPages({ projects: [] }).pages, [[]])
})

test('hovering More projects opens the next wheel, and opened wheels stay open', () => {
  const pages = shapesOf(20)
  const opened = run(pages, [pointAt(0, 7, 8)])
  assert.equal(opened.depth, 2, 'More projects on the first wheel opens a second')
  assert.equal(opened.action, null, 'hovering opens nothing else')

  const third = run(pages, [pointAt(0, 7, 8), pointAt(1, 7, 8)])
  assert.equal(third.depth, 3, 'More projects on the second wheel opens a third')

  const back = run(pages, [pointAt(0, 7, 8), pointAt(1, 7, 8), pointAt(0, 2, 8)])
  assert.equal(back.depth, 3, 'going back to the first wheel keeps every wheel open')
  assert.deepEqual([back.active, back.selection], [0, 2])

  const last = run(pages, [pointAt(0, 7, 8), pointAt(1, 7, 8), pointAt(2, 5, 6)])
  assert.equal(last.depth, 3, 'the last wheel has no More projects')
  assert.deepEqual([last.active, last.selection], [2, 5])
})

test('an earlier wheel’s More projects does not open another wheel', () => {
  const pages = shapesOf(20)
  const state = run(pages, [pointAt(0, 7, 8), pointAt(1, 3, 8), pointAt(0, 7, 8)])
  assert.equal(state.depth, 2)
})

test('outside every wheel the newest wheel takes the pointer’s direction', () => {
  const pages = shapesOf(20)
  const state = run(pages, [pointAt(0, 7, 8), pointAt(null, 2, 8)])
  assert.deepEqual([state.active, state.selection], [1, 2])
})

test('clicking a project in any open wheel opens that project', () => {
  const pages = shapesOf(20)
  const state = run(pages, [
    pointAt(0, 7, 8),
    pointAt(1, 4, 8),
    { type: 'select', index: 1, wheel: 0 },
    { type: 'confirm' },
  ])
  assert.deepEqual(state.action, { kind: 'activate', wheel: 0, index: 1 })
})

test('the keyboard moves through every open wheel and opens the next one', () => {
  const pages = shapesOf(20)
  const cycle: WheelStackEvent = { type: 'cycle', step: 1 }
  const onMore = run(
    pages,
    Array.from({ length: 8 }, () => cycle),
  )
  assert.deepEqual([onMore.active, onMore.selection, onMore.depth], [0, 7, 2])
  const intoSecond = run(
    pages,
    Array.from({ length: 9 }, () => cycle),
  )
  assert.deepEqual([intoSecond.active, intoSecond.selection], [1, 0])
  const backOut = run(pages, [
    ...Array.from({ length: 9 }, () => cycle),
    { type: 'cycle', step: -1 },
  ])
  assert.deepEqual([backOut.active, backOut.selection], [0, 7])
  const digit = run(pages, [
    ...Array.from({ length: 9 }, () => cycle),
    { type: 'select', index: 2 },
    { type: 'confirm' },
  ])
  assert.deepEqual(digit.action, { kind: 'activate', wheel: 1, index: 2 })
})

test('letting go or Escape closes every wheel', () => {
  const pages = shapesOf(20)
  assert.deepEqual(run(pages, [pointAt(0, 7, 8), { type: 'release' }]).action, {
    kind: 'dismiss',
  })
  assert.deepEqual(
    run(pages, [
      pointAt(0, 7, 8),
      { type: 'pointer', wheel: 1, point: toward(2, 8), modifiersHeld: false },
    ]).action,
    { kind: 'dismiss' },
  )
})

test('the next wheel sits beyond More projects and stays on screen', () => {
  const radius = 244
  const pages = shapesOf(20)
  const screen = { width: 3000, height: 2000 }
  const first = { x: 1500, y: 1000 }
  const { centers } = stackCenters({ first, pages, depth: 3, radius, ...screen })
  const distance = radius * 2 * CHILD_WHEEL_DISTANCE
  // More projects is position 8 of 8: up and to the left (315°).
  assert.ok(centers[1]!.x < first.x && centers[1]!.y < first.y)
  assert.ok(
    Math.abs(Math.hypot(centers[1]!.x - first.x, centers[1]!.y - first.y) - distance) < 1,
  )

  const small = { width: 1440, height: 900 }
  const corner = { x: radius, y: radius }
  const clamped = stackCenters({
    first: corner,
    pages,
    depth: 3,
    radius,
    ...small,
  }).centers
  for (const center of clamped) {
    assert.ok(center.x >= radius && center.x <= small.width - radius)
    assert.ok(center.y >= radius && center.y <= small.height - radius)
  }
  assert.ok(
    Math.hypot(clamped[1]!.x - corner.x, clamped[1]!.y - corner.y) > radius,
    'a wheel pushed off screen turns rather than covering the first wheel',
  )
})

test('the pointer belongs to the newest wheel it is over', () => {
  const centers = [
    { x: 500, y: 500 },
    { x: 900, y: 500 },
  ]
  assert.equal(wheelAtPoint({ point: { x: 300, y: 500 }, centers, radius: 244 }).wheel, 0)
  assert.equal(wheelAtPoint({ point: { x: 700, y: 500 }, centers, radius: 244 }).wheel, 1)
  assert.equal(
    wheelAtPoint({ point: { x: 1400, y: 500 }, centers, radius: 244 }).wheel,
    null,
  )
})
