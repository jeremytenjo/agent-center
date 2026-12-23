import { shell } from 'electron'
import { z } from 'zod'
import { appRoute } from '../appWindows/appWindow'
import { navigatePreviewUrl } from '../loadPreviewUrl/loadPreviewUrl'
import { applyPreviewBounds } from '../previewHandoff/previewHandoff'
import { openPreview } from './openPreview'
import {
  changePreviewZoom,
  showPreviewPageMenu,
  togglePreviewDevTools,
} from './previewPageMenu'
import { applyPreviewEmulation, removePreview, sendPreviewState } from './previewViews'

const previewId = z.object({ id: z.string() })

/** Browser panel tabs: native preview views placed over the workspace page. */
export function previewRoutes(props: {
  previewSession: (project: string) => Electron.Session
}) {
  return [
    appRoute({
      channel: 'preview:create',
      mode: 'invoke',
      sender: 'appFrame',
      denied: 'Invalid preview',
      args: [z.object({ id: z.string(), url: z.string() })],
      handle: ({ target, args: [preview] }) => {
        const profileProject = target.projectsScreen ? '' : target.project
        return openPreview(target, {
          ...preview,
          session: () => props.previewSession(profileProject),
        })
      },
    }),
    appRoute({
      channel: 'preview:navigate',
      mode: 'invoke',
      sender: 'appFrame',
      denied: 'Invalid preview',
      args: [z.object({ id: z.string(), url: z.string() })],
      handle: async ({ target, args: [{ id, url }] }) => {
        const view = target.views.get(id)
        if (!view) throw new Error('Preview is not available')
        await navigatePreviewUrl(view, url)
        sendPreviewState(target, id, view)
      },
    }),
    appRoute({
      channel: 'preview:capture',
      mode: 'invoke',
      sender: 'appFrame',
      args: [z.string()],
      handle: async ({ target, args: [id] }) => {
        const view = target.views.get(id)
        if (!view) return ''
        const image = await view.webContents.capturePage()
        return image.isEmpty() ? '' : image.toDataURL()
      },
    }),
    appRoute({
      channel: 'preview:clear-storage',
      mode: 'invoke',
      sender: 'appFrame',
      denied: 'Invalid preview',
      args: [previewId],
      handle: async ({ target, args: [{ id }] }) => {
        const view = target.views.get(id)
        if (!view) throw new Error('Preview is not available')
        try {
          const origin = new URL(view.webContents.getURL()).origin
          await view.webContents.session.clearStorageData({ origin })
        } catch {
          throw new Error('Clear storage needs a loaded website.')
        }
        view.webContents.reload()
        return null
      },
    }),
    ...previewPageControls(),
    ...previewSearchAndLinks(),
    ...previewLayoutRoutes(),
    appRoute({
      channel: 'preview:reload',
      mode: 'send',
      sender: 'appFrame',
      args: [z.string()],
      handle: ({ target, args: [id] }) => {
        target.views.get(id)?.webContents.reload()
      },
    }),
    appRoute({
      channel: 'preview:remove',
      mode: 'send',
      sender: 'appFrame',
      args: [z.string()],
      handle: ({ target, args: [id] }) => removePreview(target, id),
    }),
  ]
}

function previewPageControls() {
  return [
    appRoute({
      channel: 'preview:page-menu',
      mode: 'send',
      sender: 'appFrame',
      args: [previewId],
      handle: ({ target, args: [{ id }] }) => {
        const view = target.views.get(id)
        if (view) showPreviewPageMenu(target, id, view)
      },
    }),
    appRoute({
      channel: 'preview:back',
      mode: 'send',
      sender: 'appFrame',
      args: [previewId],
      handle: ({ target, args: [{ id }] }) => {
        const content = target.views.get(id)?.webContents
        if (content && content.navigationHistory.getActiveIndex() > 0)
          void content.executeJavaScript('history.back()').catch(() => undefined)
      },
    }),
    appRoute({
      channel: 'preview:forward',
      mode: 'send',
      sender: 'appFrame',
      args: [previewId],
      handle: ({ target, args: [{ id }] }) => {
        const content = target.views.get(id)?.webContents
        if (content?.navigationHistory.canGoForward())
          content.navigationHistory.goForward()
      },
    }),
    appRoute({
      channel: 'preview:toggle-devtools',
      mode: 'send',
      sender: 'appFrame',
      args: [previewId],
      handle: ({ target, args: [{ id }] }) => {
        const content = target.views.get(id)?.webContents
        if (content) togglePreviewDevTools(content)
      },
    }),
    appRoute({
      channel: 'preview:zoom',
      mode: 'send',
      sender: 'appFrame',
      args: [z.object({ id: z.string(), action: z.enum(['in', 'out', 'reset']) })],
      handle: ({ target, args: [{ id, action }] }) => {
        const content = target.views.get(id)?.webContents
        if (content) changePreviewZoom(content, action)
      },
    }),
  ]
}

function previewSearchAndLinks() {
  return [
    appRoute({
      channel: 'preview:find',
      mode: 'send',
      sender: 'appFrame',
      args: [
        z.object({
          id: z.string(),
          text: z.string(),
          forward: z.unknown().optional(),
          findNext: z.unknown().optional(),
        }),
      ],
      handle: ({ target, args: [props] }) => {
        const content = target.views.get(props.id)?.webContents
        if (!content) return
        const text = props.text.slice(0, 1000)
        if (!text) {
          content.stopFindInPage('clearSelection')
          return
        }
        content.findInPage(text, {
          forward: props.forward !== false,
          findNext: props.findNext === true,
        })
      },
    }),
    appRoute({
      channel: 'preview:stop-find',
      mode: 'send',
      sender: 'appFrame',
      args: [previewId],
      handle: ({ target, args: [{ id }] }) => {
        target.views.get(id)?.webContents.stopFindInPage('clearSelection')
      },
    }),
    appRoute({
      channel: 'preview:open-external',
      mode: 'send',
      sender: 'appFrame',
      args: [previewId],
      handle: ({ target, args: [{ id }] }) => {
        const address = target.views.get(id)?.webContents.getURL()
        if (address && /^https?:/i.test(address)) void shell.openExternal(address)
      },
    }),
  ]
}

function previewLayoutRoutes() {
  return [
    appRoute({
      channel: 'preview:bounds',
      mode: 'send',
      sender: 'appFrame',
      args: [
        z.object({
          id: z.string(),
          bounds: z.object({
            x: z.number(),
            y: z.number(),
            width: z.number(),
            height: z.number(),
          }),
          visible: z.unknown().optional(),
          handoff: z.unknown().optional(),
        }),
      ],
      handle: ({ target, args: [{ id, bounds, visible, handoff }] }) => {
        const view = target.views.get(id)
        if (!view) return
        if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite))
          return
        const covers = () => [target.projectTransition, target.launchCover]
        const host = { window: target.window, views: target.views, covers }
        applyPreviewBounds({ host, view, bounds, visible, handoff })
        if (target.previewEmulations.has(id)) applyPreviewEmulation(target, id, view)
      },
    }),
    appRoute({
      channel: 'preview:emulate',
      mode: 'send',
      sender: 'appFrame',
      args: [
        z.object({
          id: z.string(),
          enabled: z.unknown().optional(),
          width: z.unknown().optional(),
          height: z.unknown().optional(),
        }),
      ],
      handle: ({ target, args: [props] }) => {
        const view = target.views.get(props.id)
        if (!view) return
        if (!props.enabled) {
          target.previewEmulations.delete(props.id)
          view.webContents.disableDeviceEmulation()
          return
        }
        const width = Math.round(Number(props.width))
        const height = Math.round(Number(props.height))
        const fits = (value: number) =>
          Number.isFinite(value) && value >= 200 && value <= 5000
        if (!fits(width) || !fits(height)) return
        target.previewEmulations.set(props.id, { width, height })
        applyPreviewEmulation(target, props.id, view)
      },
    }),
  ]
}
