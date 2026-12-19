import { session, type WebContentsView } from 'electron'

import { readInspectorRequest } from '../../inspectorRequest/inspectorRequest'
import {
  persistExistingSessionCookies,
  watchSessionCookies,
} from '../../sessionPersistence/sessionPersistence'
import { projectPreviewPartition } from '../browserProfiles'

type PreviewSessionOwner = {
  views: Map<string, WebContentsView>
}

export function createPreviewSessionResolver<TOwner extends PreviewSessionOwner>(props: {
  userData: string
  liveOwners: () => TOwner[]
  onInspectFile: (
    owner: TOwner,
    request: NonNullable<ReturnType<typeof readInspectorRequest>['request']>,
  ) => void
}): { resolve: (project: string) => Electron.Session; sessions: Set<Electron.Session> } {
  const previewSessions = new Set<Electron.Session>()

  const resolve = (project: string): Electron.Session => {
    const webSession = session.fromPartition(
      projectPreviewPartition({ userData: props.userData, project }).partition,
    )
    if (previewSessions.has(webSession)) return webSession
    previewSessions.add(webSession)
    // Keep Electron's own user agent and request headers, like VS Code's
    // integrated browser. Claiming to be Chrome while the client hints say
    // otherwise is the mismatch Google's sign-in rejects.
    watchSessionCookies({ session: webSession })
    void persistExistingSessionCookies({ session: webSession }).catch(() => undefined)
    webSession.webRequest.onBeforeRequest(
      {
        urls: ['http://127.0.0.1:*/*', 'http://localhost:*/*'],
        types: ['xhr', 'image'],
      },
      (details, callback) => {
        if (details.resourceType !== 'xhr' && details.resourceType !== 'image') {
          callback({ cancel: false })
          return
        }
        const owner = props
          .liveOwners()
          .find((item) =>
            [...item.views.values()].some(
              (view) => view.webContents.id === details.webContentsId,
            ),
          )
        if (!owner) {
          callback({ cancel: false })
          return
        }
        const request = readInspectorRequest({ url: details.url }).request
        if (!request) {
          callback({ cancel: false })
          return
        }
        callback({ cancel: true })
        props.onInspectFile(owner, request)
      },
    )
    return webSession
  }

  return { resolve, sessions: previewSessions }
}
