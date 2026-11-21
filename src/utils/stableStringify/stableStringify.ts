/**
 * Deterministic JSON serialization used for plan, rubric, and decision hashes.
 * Object keys are sorted; array order is preserved because it can be meaningful.
 */
export function stableStringify(props: { value: unknown }): string {
  return JSON.stringify(sortValue({ value: props.value }))
}

function sortValue(props: { value: unknown }): unknown {
  const value = props.value
  if (Array.isArray(value)) {
    return value.map((item) => sortValue({ value: item }))
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, item]) => item !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, sortValue({ value: item })]),
    )
  }
  return value
}
