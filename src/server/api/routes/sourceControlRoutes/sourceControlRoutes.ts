import { generatePromotionMessage } from '../../../../core/sourceControl/generateCommitMessage'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { readBody, sendJson } from '../../http/http'
import { handleSourceControl } from '../../handleSourceControl/handleSourceControl'
import type { Route } from '../../routeContext/routeContext'

export const sourceControlRoutes: Route[] = [
  {
    method: 'POST',
    path: '/api/source-control/promotion-message',
    when: () =>
      process.env.AGENT_CENTER_DESKTOP === '1' &&
      process.env.AGENT_CENTER_SOURCE === '1' &&
      Boolean(process.env.AGENT_CENTER_HOME),
    handle: async ({ request, response }) => {
      try {
        const body = await generatePromotionMessage({
          hostHome: process.env.AGENT_CENTER_HOME!,
          request: await readBody({ request }),
        })
        sendJson({ response, status: 200, body })
      } catch (error) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            error instanceof Error
              ? error.message
              : 'Could not generate a commit message.',
        })
      }
    },
  },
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
