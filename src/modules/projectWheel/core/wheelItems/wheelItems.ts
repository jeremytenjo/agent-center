import type { ProjectWheelProject, WheelItem } from '../projectWheelTypes'

/** The most positions the wheel shows; more would shrink labels until unreadable. */
export const WHEEL_CAPACITY = 8

/**
 * The wheel's positions, in the order the projects arrive (the project list's
 * own order, pinned projects first), so each project keeps its place between
 * activations. Past capacity the last position becomes More projects. Adding a
 * project is the hub's Add project button, so it never takes a position.
 */
export function wheelItems(props: {
  projects: ProjectWheelProject[]
  capacity?: number
}): { items: WheelItem[] } {
  const capacity = Math.max(1, props.capacity ?? WHEEL_CAPACITY)
  const asItem = (project: ProjectWheelProject): WheelItem => ({
    kind: 'project',
    id: project.id,
    project,
  })
  if (props.projects.length <= capacity) return { items: props.projects.map(asItem) }
  const shown = props.projects.slice(0, capacity - 1)
  return {
    items: [
      ...shown.map(asItem),
      {
        kind: 'more-projects',
        id: 'more-projects',
        hidden: props.projects.length - shown.length,
      },
    ],
  }
}

/**
 * Every wheel's positions: the first wheel as `wheelItems` lays it out, then
 * one more wheel per More projects, each holding the projects the previous
 * one had no room for, with its own More projects while projects remain.
 */
export function wheelPages(props: {
  projects: ProjectWheelProject[]
  capacity?: number
}): {
  pages: WheelItem[][]
} {
  const pages: WheelItem[][] = []
  let remaining = props.projects
  do {
    const { items } = wheelItems({ projects: remaining, capacity: props.capacity })
    pages.push(items)
    remaining = remaining.slice(items.filter((item) => item.kind === 'project').length)
  } while (remaining.length > 0)
  return { pages }
}
