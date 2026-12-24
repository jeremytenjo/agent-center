import type { WebContentsView } from 'electron'
import type { AppWindow } from '../appWindows/appWindow'
import { loadPreviewUrl } from '../loadPreviewUrl/loadPreviewUrl'
import { readPreviewKeyShortcut, type PreviewKeyAction } from './previewKeyShortcut'
import {
  changePreviewZoom,
  showPreviewPageMenu,
  togglePreviewDevTools,
} from './previewPageMenu'
import { openPopupsAsTabs, takePendingPopup } from './previewPopups'
import { createPreviewContents, sendPreviewState } from './previewViews'

/** Shortcuts the workspace page handles: the channel and what it is sent. */
const pageRequests: Partial<
  Record<PreviewKeyAction, (id: string) => [channel: string, ...args: unknown[]]>
> = {
  'npm-scripts': (id) => ['preview:open-npm-scripts-request', { id }],
  'cycle-next': (id) => ['preview:cycle-section-tab', { id, direction: 'next' }],
  'cycle-previous': (id) => ['preview:cycle-section-tab', { id, direction: 'previous' }],
  find: (id) => ['preview:find-request', { id }],
  'focus-address': (id) => ['preview:focus-address', { id }],
  'file-search': () => ['preview:open-file-search-request'],
  'reopen-tab': (id) => ['preview:reopen-closed-tab', { id }],
  'new-tab': (id) => ['preview:new-tab-request', { id }],
  'close-tab': (id) => ['preview:close-tab-request', { id }],
}

const zoomActions: Partial<Record<PreviewKeyAction, 'in' | 'out' | 'reset'>> = {
  'zoom-in': 'in',
  'zoom-out': 'out',
  'zoom-reset': 'reset',
}

/**
 * Shows a preview page in a Browser panel tab. A tab keeps its view across
 * calls; a new tab adopts a waiting popup or gets a new view.
 */
export async function openPreview(
  target: AppWindow,
  props: { id: string; url: string; session: () => Electron.Session },
): Promise<void> {
  const { window, views } = target
  const url = new URL(props.url)
  if (url.href !== 'about:blank' && !['http:', 'https:'].includes(url.protocol))
    throw new Error('Preview must use an HTTP or HTTPS URL')
  const retained = views.get(props.id)
  const adopted = retained ? undefined : takePendingPopup(target, props.id)
  const view =
    retained ??
    attachPreview(target, {
      id: props.id,
      session: props.session,
      view:
        adopted && !adopted.webContents.isDestroyed()
          ? adopted
          : createPreviewContents({ session: props.session() }),
    })
  let sameOrigin = false
  if (retained && props.id.startsWith('workspace-')) {
    try {
      sameOrigin = new URL(view.webContents.getURL()).origin === url.origin
    } catch {
      /* Load the requested URL. */
    }
  }
  // An adopted popup is already loading its page and must keep its opener.
  if (!adopted && (!retained || !sameOrigin)) await loadPreviewUrl(view, url.href)
  sendPreviewState(target, props.id, view)
  const title = view.webContents.getTitle()
  if (title && !window.isDestroyed())
    window.webContents.send('preview:metadata', { id: props.id, title })
}

/** Adds a new view to the window as the tab `id`, wired to the workspace page. */
function attachPreview(
  target: AppWindow,
  props: { id: string; view: WebContentsView; session: () => Electron.Session },
): WebContentsView {
  const { window, views, previewEmulations } = target
  const { id, view } = props
  const content = view.webContents
  content.on('context-menu', (_event, params) => {
    showPreviewPageMenu(target, id, view, params.selectionText)
  })
  content.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const { action } = readPreviewKeyShortcut(input)
    if (!action) return
    if (action === 'back' || action === 'forward') {
      const history = content.navigationHistory
      if (!(action === 'back' ? history.canGoBack() : history.canGoForward())) return
      event.preventDefault()
      if (action === 'back') history.goBack()
      else history.goForward()
      return
    }
    event.preventDefault()
    if (action === 'devtools') return togglePreviewDevTools(content)
    if (action === 'reload') return content.reload()
    const zoom = zoomActions[action]
    if (zoom) return changePreviewZoom(content, zoom)
    const request = pageRequests[action]?.(id)
    if (!request) return
    window.webContents.focus()
    window.webContents.send(...request)
  })
  views.set(id, view)
  window.contentView.addChildView(view)
  // A page that closes itself (an OAuth popup after sign-in) closes its tab.
  content.once('destroyed', () => {
    if (views.get(id) !== view) return
    views.delete(id)
    previewEmulations.delete(id)
    if (!window.isDestroyed()) {
      window.contentView.removeChildView(view)
      window.webContents.send('preview:closed', { id })
    }
  })
  const sendMetadata = (metadata: { title?: string; favicon?: string }) => {
    if (views.get(id) === view && !window.isDestroyed())
      window.webContents.send('preview:metadata', { id, ...metadata })
  }
  const sendState = () => sendPreviewState(target, id, view)
  content.on('did-start-loading', sendState)
  content.on('did-stop-loading', sendState)
  content.on('did-navigate', sendState)
  content.on('did-navigate-in-page', sendState)
  content.on('did-fail-load', sendState)
  content.on('devtools-opened', sendState)
  content.on('devtools-closed', sendState)
  content.on('page-title-updated', (_event, title) => sendMetadata({ title }))
  content.on('page-favicon-updated', (_event, favicons) =>
    sendMetadata({ favicon: favicons[0] ?? '' }),
  )
  content.on('did-navigate', (_event, address) => {
    try {
      sendMetadata({ favicon: new URL('/favicon.ico', address).href })
    } catch {
      sendMetadata({ favicon: '' })
    }
  })
  openPopupsAsTabs(target, { openerId: id, view, session: props.session })
  return view
}
