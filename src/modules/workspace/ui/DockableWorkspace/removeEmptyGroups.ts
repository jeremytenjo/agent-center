export type DockableWorkspaceGroup = { panels: unknown[] }
export type RemoveEmptyGroupsProps<
  TGroup extends DockableWorkspaceGroup = DockableWorkspaceGroup,
> = {
  groups: TGroup[]
  removeGroup: (group: TGroup) => void
}

/**
 * Removes Dockview groups that no longer contain a panel. Empty groups are
 * serialized with the layout and show up as empty columns after a reload.
 */
export default function removeEmptyGroups<TGroup extends DockableWorkspaceGroup>(
  props: RemoveEmptyGroupsProps<TGroup>,
) {
  const emptyGroups = props.groups.filter((group) => {
    return group.panels.length === 0
  })
  if (!emptyGroups.length) return { removedCount: 0 }
  if (emptyGroups.length >= props.groups.length) return { removedCount: 0 }
  let removedCount = 0
  emptyGroups.forEach((group) => {
    try {
      props.removeGroup(group)
      removedCount += 1
    } catch {
      /* Keep the rest of the layout usable. */
    }
  })
  return { removedCount }
}

export type RemoveEmptyGroupsReturn = ReturnType<typeof removeEmptyGroups>
