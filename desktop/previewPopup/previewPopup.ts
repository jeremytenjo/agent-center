export type PreviewPopupAction = 'window' | 'external' | 'deny'

/**
 * OAuth providers need a real popup that keeps the opener relationship, so
 * script-opened windows stay in the app. Plain links keep opening externally.
 */
export function readPreviewPopupAction(props: { url: string; disposition: string }): {
  action: PreviewPopupAction
} {
  const scriptOpened = props.disposition === 'new-window'
  if (props.url === 'about:blank') return { action: scriptOpened ? 'window' : 'deny' }
  if (!/^https?:/i.test(props.url)) return { action: 'deny' }
  return { action: scriptOpened ? 'window' : 'external' }
}
