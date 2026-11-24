/** Maps Cmd+Left/Right (and Cmd+Shift is left alone) to browser history. */
export function readPreviewHistoryShortcut(props: {
  key: string
  meta: boolean
  shift: boolean
  alt: boolean
}): { action: 'back' | 'forward' | null } {
  if (!props.meta || props.shift || props.alt) return { action: null }
  const key = props.key.toLowerCase()
  if (key === 'arrowleft') return { action: 'back' }
  if (key === 'arrowright') return { action: 'forward' }
  return { action: null }
}
