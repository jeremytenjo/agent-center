import { readPreviewHistoryShortcut } from '../previewHistoryShortcut/previewHistoryShortcut'

export type PreviewKeyAction =
  | 'npm-scripts'
  | 'back'
  | 'forward'
  | 'devtools'
  | 'reload'
  | 'cycle-next'
  | 'cycle-previous'
  | 'find'
  | 'focus-address'
  | 'file-search'
  | 'reopen-tab'
  | 'new-tab'
  | 'close-tab'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'

/**
 * The app shortcut a key press in a preview page stands for. Preview pages
 * keep keyboard focus, so Agent Center reads its own shortcuts here before the
 * page sees them; any other key goes to the page.
 */
export function readPreviewKeyShortcut(props: {
  key: string
  code: string
  alt: boolean
  meta: boolean
  control: boolean
  shift: boolean
}): { action: PreviewKeyAction | null } {
  const { alt, meta, control, shift } = props
  if (alt && !meta && !control && !shift && props.code === 'KeyA')
    return { action: 'npm-scripts' }
  if (alt) return { action: null }
  const history = readPreviewHistoryShortcut({ key: props.key, meta, shift, alt }).action
  if (history) return { action: history }
  const key = props.key.toLowerCase()
  if (key === 'f12') return { action: 'devtools' }
  if (!meta && !control) return { action: null }
  if (key === 'r' && !shift) return { action: 'reload' }
  if (key === 'tab') return { action: shift ? 'cycle-previous' : 'cycle-next' }
  if (key === 'f') return { action: 'find' }
  if (key === 'l' && !shift) return { action: 'focus-address' }
  if (key === 'p' && !shift) return { action: 'file-search' }
  if (key === 't') return { action: shift ? 'reopen-tab' : 'new-tab' }
  if (key === 'w' && !shift) return { action: 'close-tab' }
  if (key === '=' || key === '+' || key === 'add') return { action: 'zoom-in' }
  if (key === '-' || key === 'subtract') return { action: 'zoom-out' }
  if (key === '0') return { action: 'zoom-reset' }
  return { action: null }
}
