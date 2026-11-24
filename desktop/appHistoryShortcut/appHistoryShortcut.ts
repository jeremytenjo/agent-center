/**
 * Maps Cmd+Left/Right to back and forward for the Agent Center window. Text
 * fields keep their native caret movement.
 */
export function readAppHistoryShortcut(props: {
  key: string
  meta: boolean
  shift: boolean
  alt: boolean
  editableFocus: boolean
}): { action: 'back' | 'forward' | null } {
  if (!props.meta || props.shift || props.alt) return { action: null }
  if (props.editableFocus) return { action: null }
  const key = props.key.toLowerCase()
  if (key === 'arrowleft') return { action: 'back' }
  if (key === 'arrowright') return { action: 'forward' }
  return { action: null }
}
