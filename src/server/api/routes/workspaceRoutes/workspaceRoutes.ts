import { z } from 'zod'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'

export const workspaceRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/workspaces/dev-servers',
    handle: async ({ response, devServers, mainPreviewUrl }) => {
      sendJson({
        response,
        status: 200,
        body: {
          baseUrl: await mainPreviewUrl(),
          servers: devServers.views(),
        },
      })
    },
  },
  {
    method: 'POST',
    path: '/api/workspaces/dev-servers',
    handle: async ({ request, response, workspaces, devServers }) => {
      const input = z
        .object({
          workspaceId: z.string().min(1),
          action: z.enum(['start', 'stop', 'restart']),
        })
        .strict()
        .parse(await readBody({ request }))
      const workspace = await workspaces.resolve(input.workspaceId)
      if (workspace.main)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message:
            "Main uses the project's own development server. Start it outside Agent Center.",
        })
      if (input.action === 'stop') {
        sendJson({
          response,
          status: 200,
          body: { server: await devServers.stop(workspace.id) },
        })
        return
      }
      if (input.action === 'restart') await devServers.stop(workspace.id)
      const host = request.headers.host ?? ''
      const agentCenterUrl = /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(host)
        ? `http://${host}`
        : undefined
      sendJson({
        response,
        status: 200,
        body: {
          server: await devServers.start({
            workspaceId: workspace.id,
            root: workspace.path,
            name: workspace.name,
            ...(agentCenterUrl ? { agentCenterUrl } : {}),
          }),
        },
      })
    },
  },
]
