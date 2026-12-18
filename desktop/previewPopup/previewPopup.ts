export type PreviewPopupAction = 'tab' | 'deny'

/**
 * Links and popups from a preview page open as in-app Browser tabs. Script-opened
 * windows keep the opener relationship there, so OAuth popups can post back.
 * Other schemes are blocked.
 */
export function readPreviewPopupAction(props: { url: string; disposition: string }): {
  action: PreviewPopupAction
} {
  if (props.url === 'about:blank')
    return { action: props.disposition === 'new-window' ? 'tab' : 'deny' }
  if (!/^https?:/i.test(props.url)) return { action: 'deny' }
  return { action: 'tab' }
}
