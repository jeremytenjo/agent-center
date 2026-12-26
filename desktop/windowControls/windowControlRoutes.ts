import { Menu, type BrowserWindow } from 'electron'
import { z } from 'zod'
import {
  buildTitleBarMenu,
  type TitleBarMenuState,
} from '../buildTitleBarMenu/buildTitleBarMenu'
import { ipcRouteFor } from '../ipcRoutes/ipcRoute'
import {
  readProjectWindowPreferences,
  writeProjectWindowPreferences,
} from '../windowPreferences/windowPreferences'
import { setChatViewWindow, type ChatViewRequest } from './chatViewWindow'
import { shareFile } from './shareFile/shareFile'

export type ControlledWindow = {
  window: BrowserWindow
  project: string
  projectsScreen: boolean
}

const route = ipcRouteFor<ControlledWindow>()
const INVALID_WINDOW = 'Invalid window'

// The Projects screen is not a project, so its state is not saved.
const projectOf = (target: ControlledWindow): string | undefined =>
  target.projectsScreen ? undefined : target.project

/**
 * The window renderer IPC: Pin to Top, Chat View and hidden panel tabs. All
 * are saved per project, so a reload or a later window of the project restores
 * them.
 */
export function windowControlRoutes(props: {
  userDataDirectory: string
  onReloadHost?: (window: BrowserWindow) => void
}) {
  const directory = props.userDataDirectory
  return [
    route({
      channel: 'window:share-file',
      mode: 'invoke',
      sender: 'window',
      args: [
        z.object({
          filename: z.string().min(1).max(255),
          bytes: z
            .instanceof(ArrayBuffer)
            .refine((bytes) => bytes.byteLength <= 100 * 1024 * 1024),
        }),
      ],
      handle: ({ target, args: [file] }) =>
        shareFile({
          directory,
          window: target.window,
          filename: file.filename,
          bytes: file.bytes,
        }),
    }),
    /**
     * Code Inspector opens the source line while the click still belongs to the
     * preview or another window. Focus the app window and its web contents so
     * the editor can take the caret the inspector just revealed.
     */
    route({
      channel: 'window:focus',
      mode: 'send',
      sender: 'window',
      handle: ({ target: { window } }) => {
        if (window.isMinimized()) window.restore()
        window.show()
        window.focus()
        window.webContents.focus()
      },
    }),
    route({
      channel: 'window:toggle-always-on-top',
      mode: 'invoke',
      sender: 'window',
      denied: INVALID_WINDOW,
      handle: ({ target }) => {
        const { window } = target
        const pinned = !window.isAlwaysOnTop()
        window.setAlwaysOnTop(pinned)
        const actual = window.isAlwaysOnTop()
        const project = projectOf(target)
        if (!project) return actual
        try {
          writeProjectWindowPreferences({
            directory,
            project,
            preferences: { alwaysOnTop: actual },
          })
        } catch (error) {
          window.setAlwaysOnTop(!pinned)
          throw error
        }
        return actual
      },
    }),
    route({
      channel: 'window:is-always-on-top',
      mode: 'invoke',
      sender: 'window',
      denied: INVALID_WINDOW,
      handle: ({ target }) => target.window.isAlwaysOnTop(),
    }),
    ...composerPreferenceRoutes({ directory }),
    route({
      channel: 'window:title-menu',
      mode: 'send',
      sender: 'window',
      args: [z.unknown()],
      handle: ({ target: { window }, args: [state] }) => {
        const { items } = buildTitleBarMenu({
          ...(state as TitleBarMenuState | undefined),
          onAction: (action) =>
            window.webContents.send('window:title-menu-action', action),
          onReload: () => props.onReloadHost?.(window),
        })
        Menu.buildFromTemplate(items).popup({ window })
      },
    }),
    route({
      channel: 'window:reload-host',
      mode: 'send',
      sender: 'window',
      handle: ({ target }) => props.onReloadHost?.(target.window),
    }),
  ]
}

function composerPreferenceRoutes({ directory }: { directory: string }) {
  const preferencesOf = (target: ControlledWindow) => {
    const project = projectOf(target)
    return project ? readProjectWindowPreferences({ directory, project }) : undefined
  }

  return [
    route({
      channel: 'window:chat-view',
      mode: 'invoke',
      sender: 'window',
      denied: INVALID_WINDOW,
      args: [z.unknown()],
      handle: ({ target, args: [request] }) => {
        setChatViewWindow(target.window, request as ChatViewRequest, {
          savedSize: preferencesOf(target)?.chatViewSize,
        })
      },
    }),
    // Read synchronously so the page starts in the saved view, without a flash.
    route({
      channel: 'window:read-chat-view',
      mode: 'sync',
      sender: 'window',
      refused: { value: false },
      handle: ({ target }) => preferencesOf(target)?.chatView ?? false,
    }),
    route({
      channel: 'window:save-chat-view',
      mode: 'invoke',
      sender: 'window',
      denied: INVALID_WINDOW,
      invalid: 'Invalid chat view',
      args: [z.boolean()],
      handle: ({ target, args: [enabled] }) => {
        const project = projectOf(target)
        if (!project) return
        writeProjectWindowPreferences({
          directory,
          project,
          preferences: { chatView: enabled },
        })
      },
    }),
    route({
      channel: 'window:read-hidden-panels',
      mode: 'sync',
      sender: 'window',
      refused: { value: [] },
      handle: ({ target }) => preferencesOf(target)?.hiddenPanels ?? [],
    }),
    route({
      channel: 'window:save-hidden-panels',
      mode: 'invoke',
      sender: 'window',
      denied: INVALID_WINDOW,
      invalid: 'Invalid hidden panels',
      args: [z.array(z.string().max(200)).max(50)],
      handle: ({ target, args: [hiddenPanels] }) => {
        const project = projectOf(target)
        if (!project) return
        writeProjectWindowPreferences({
          directory,
          project,
          preferences: { hiddenPanels },
        })
      },
    }),
  ]
}
