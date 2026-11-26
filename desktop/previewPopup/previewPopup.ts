export type PreviewPopupAction = 'tab' | 'external' | 'deny'

/**
 * OAuth providers need a popup that keeps the opener relationship, so
 * script-opened windows open as in-app tabs. Plain links keep opening externally.
 */
export function readPreviewPopupAction(props: { url: string; disposition: string }): {
  action: PreviewPopupAction
} {
  const scriptOpened = props.disposition === 'new-window'
  if (props.url === 'about:blank') return { action: scriptOpened ? 'tab' : 'deny' }
  if (!/^https?:/i.test(props.url)) return { action: 'deny' }
  return { action: scriptOpened ? 'tab' : 'external' }
}
