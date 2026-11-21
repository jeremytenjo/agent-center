const featureStatusPriority = { review: 0, in_progress: 1, ready: 2 } as const

export function sortFeaturesByStatus<T extends { status: string; pinnedAt?: string }>(
  features: T[],
): T[] {
  return [...features].sort((first, second) => {
    const pinned = Number(Boolean(second.pinnedAt)) - Number(Boolean(first.pinnedAt))
    if (pinned) return pinned
    const firstPriority =
      featureStatusPriority[first.status as keyof typeof featureStatusPriority] ?? 3
    const secondPriority =
      featureStatusPriority[second.status as keyof typeof featureStatusPriority] ?? 3
    return firstPriority - secondPriority
  })
}
