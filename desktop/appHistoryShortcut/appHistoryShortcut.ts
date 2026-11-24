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

/** Only entries from the app's own origin are safe to restore. */
export function isAppHistoryUrl(props: { url: string; appUrl: string }): boolean {
  if (!props.url || !props.appUrl) return false
  return (
    props.url === props.appUrl ||
    props.url.startsWith(`${props.appUrl}/`) ||
    props.url.startsWith(`${props.appUrl}#`)
  )
}
