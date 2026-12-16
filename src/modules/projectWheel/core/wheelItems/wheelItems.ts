import type { ProjectWheelProject, WheelItem } from "../projectWheelTypes";

/** The most positions the wheel shows; more would shrink labels until unreadable. */
export const WHEEL_CAPACITY = 8;

/**
 * The wheel's positions, in the order the projects arrive (the project list's
 * own order, pinned projects first), so each project keeps its place between
 * activations. New project takes the last position when there is room; past
 * capacity the last position becomes More projects.
 */
export function wheelItems(props: {
  projects: ProjectWheelProject[];
  capacity?: number;
}): { items: WheelItem[] } {
  const capacity = Math.max(1, props.capacity ?? WHEEL_CAPACITY);
  const asItem = (project: ProjectWheelProject): WheelItem => ({
    kind: "project",
    id: project.id,
    project,
  });
  if (props.projects.length < capacity)
    return {
      items: [
        ...props.projects.map(asItem),
        { kind: "new-project", id: "new-project" },
      ],
    };
  if (props.projects.length === capacity)
    return { items: props.projects.map(asItem) };
  const shown = props.projects.slice(0, capacity - 1);
  return {
    items: [
      ...shown.map(asItem),
      {
        kind: "more-projects",
        id: "more-projects",
        hidden: props.projects.length - shown.length,
      },
    ],
  };
}
