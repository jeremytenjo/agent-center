import { detectElectronApp } from '../../../../core/repositories/electronApp/electronApp'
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
  {
    method: 'GET',
    path: '/api/electron-preview',
    handle: async ({ response, url, workspaces, electronPreviews }) => {
      const workspaceId = url.searchParams.get('workspaceId')?.trim() || 'main'
      const root = await workspaces.resolveRoot(workspaceId)
      sendJson({
        response,
        status: 200,
        body: {
          app: await detectElectronApp({ root }),
          preview: electronPreviews.get(workspaceId),
        },
      })
    },
  },
  {
    method: 'POST',
    path: '/api/electron-preview',
    handle: async ({ request, response, workspaces, electronPreviews }) => {
      const input = z
        .object({
          workspaceId: z.string().min(1),
          action: z.enum(['start', 'stop', 'restart', 'show', 'select-target']),
          targetId: z.string().min(1).max(256).optional(),
        })
        .strict()
        .parse(await readBody({ request }))
      const workspace = await workspaces.resolve(input.workspaceId)
      const target = { workspaceId: workspace.id, checkout: workspace.path }
      let preview
      if (input.action === 'start') preview = await electronPreviews.start(target)
      else if (input.action === 'restart')
        preview = await electronPreviews.restart(target)
      else if (input.action === 'stop')
        preview = await electronPreviews.stop(workspace.id)
      else if (input.action === 'show') {
        await electronPreviews.show(workspace.id)
        preview = electronPreviews.get(workspace.id)
      } else {
        if (!input.targetId)
          throw new AgentCenterError({
            code: ERROR_CODES.invalidArguments,
            message: 'Choose a window to show.',
          })
        preview = await electronPreviews.selectTarget(workspace.id, input.targetId)
      }
      sendJson({ response, status: 200, body: { preview } })
    },
  },
  {
    method: 'POST',
    path: '/api/electron-preview/input',
    handle: async ({ request, response, workspaces, electronPreviews }) => {
      const modifiers = z.number().int().min(0).max(15).optional()
      const input = z
        .object({
          workspaceId: z.string().min(1),
          event: z.discriminatedUnion('type', [
            z
              .object({
                type: z.literal('mouse'),
                action: z.enum([
                  'mousePressed',
                  'mouseReleased',
                  'mouseMoved',
                  'mouseWheel',
                ]),
                x: z.number().finite(),
                y: z.number().finite(),
                button: z.enum(['none', 'left', 'middle', 'right']).optional(),
                clickCount: z.number().int().min(0).max(3).optional(),
                deltaX: z.number().finite().optional(),
                deltaY: z.number().finite().optional(),
                modifiers,
              })
              .strict(),
            z
              .object({
                type: z.literal('key'),
                action: z.enum(['keyDown', 'keyUp', 'rawKeyDown', 'char']),
                key: z.string().max(64).optional(),
                code: z.string().max(64).optional(),
                text: z.string().max(16).optional(),
                keyCode: z.number().int().min(0).max(1024).optional(),
                modifiers,
              })
              .strict(),
            z.object({ type: z.literal('text'), text: z.string().max(10_000) }).strict(),
          ]),
        })
        .strict()
        .parse(await readBody({ request }))
      const workspace = await workspaces.resolve(input.workspaceId)
      await electronPreviews.input(workspace.id, input.event)
      sendJson({ response, status: 200, body: { ok: true } })
    },
  },
  {
    method: 'GET',
    path: '/api/electron-preview/stream',
    handle: async ({ request, response, url, workspaces, electronPreviews }) => {
      const workspace = await workspaces.resolve(url.searchParams.get('workspaceId'))
      response.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      })
      const unsubscribe = electronPreviews.subscribe(workspace.id, (event) => {
        response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
      })
      const ping = setInterval(() => response.write(': ping\n\n'), 25_000)
      request.on('close', () => {
        clearInterval(ping)
        unsubscribe()
      })
    },
  },
]
