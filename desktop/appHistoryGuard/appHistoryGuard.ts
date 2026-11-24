/**
 * Keeps Cmd+Left/Right from navigating the app window while the preview browser
 * is not focused. Cmd+Left/Right editing keys inside text fields stay native.
 */
export function blocksAppHistoryShortcut(props: {
  key: string
  meta: boolean
  shift: boolean
  alt: boolean
  editableFocus: boolean
}): boolean {
  if (!props.meta || props.shift || props.alt) return false
  if (props.editableFocus) return false
  const key = props.key.toLowerCase()
  return key === 'arrowleft' || key === 'arrowright'
}
