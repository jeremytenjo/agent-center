import { handleSourceControl } from '../../handleSourceControl/handleSourceControl'
import type { Route } from '../../routeContext/routeContext'

export const sourceControlRoutes: Route[] = [
  {
    path: /^\/api\/source-control\/(status|diff|media|generate-message|commit|push|branches|branch|discard)$/,
    handle: async ({
      request,
      response,
      url,
      projectRoot,
      options,
      match: globalSourceControl,
    }) => {
      await handleSourceControl({
        action: globalSourceControl[1],
        root: await projectRoot(),
        settingsRoot: options.root,
        request,
        response,
        url,
      })
    },
  },
]
