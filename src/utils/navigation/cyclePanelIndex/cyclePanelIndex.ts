/** Wraps the tab index so Ctrl+Tab cycles through a group in a loop. */
export function cyclePanelIndex(props: {
  index: number
  count: number
  direction: 'next' | 'previous'
}): { index: number } {
  if (props.count <= 0) return { index: -1 }
  const offset = props.direction === 'next' ? 1 : -1
  return { index: (props.index + offset + props.count) % props.count }
}
