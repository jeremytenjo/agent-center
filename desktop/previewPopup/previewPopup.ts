export type PreviewPopupAction = 'tab' | 'background-tab' | 'deny'

/**
 * Links and popups from a preview page open as in-app Browser tabs. Script-opened
 * windows keep the opener relationship there, so OAuth popups can post back.
 * Cmd-click links open as background tabs. Other schemes are blocked.
 */
export function readPreviewPopupAction(props: { url: string; disposition: string }): {
  action: PreviewPopupAction
} {
  if (props.url === 'about:blank')
    return { action: props.disposition === 'new-window' ? 'tab' : 'deny' }
  if (!/^https?:/i.test(props.url)) return { action: 'deny' }
  if (props.disposition === 'background-tab') return { action: 'background-tab' }
  return { action: 'tab' }
}
